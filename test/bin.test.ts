import { spawn, spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";

// Builds the package and runs the compiled CLI as a separate process, the way `bin` installs it.
const root = fileURLToPath(new URL("..", import.meta.url));
const pkg = JSON.parse(readFileSync(join(root, "package.json"), "utf8")) as {
  bin?: Record<string, string>;
};
const bin = join(root, pkg.bin?.["mcp-client-cli"] ?? "missing-bin-field");
let dir = "";

beforeAll(() => {
  const tsc = join(root, "node_modules", "typescript", "bin", "tsc");
  const built = spawnSync(process.execPath, [tsc, "-p", "tsconfig.build.json"], {
    cwd: root,
    encoding: "utf8",
  });
  expect(built.status, built.stdout).toBe(0);
  dir = mkdtempSync(join(tmpdir(), "bin-test-"));
}, 120_000);

afterAll(() => {
  if (dir) rmSync(dir, { recursive: true, force: true });
});

interface Result {
  status: number | null;
  stdout: string;
  stderr: string;
}

function cli(args: string[], input = ""): Promise<Result> {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [bin, ...args], { cwd: dir, timeout: 20_000 });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => {
      stdout += String(chunk);
    });
    child.stderr.on("data", (chunk) => {
      stderr += String(chunk);
    });
    child.on("error", reject);
    child.on("close", (status) => {
      resolve({ status, stdout, stderr });
    });
    child.stdin.end(input);
  });
}

// Runs src/bin.ts in this process, so the coverage gate sees the entry point too.
async function entry(args: string[]): Promise<Result> {
  const argv = process.argv;
  const exitCode = process.exitCode;
  let stdout = "";
  let stderr = "";
  const out = vi.spyOn(process.stdout, "write").mockImplementation((chunk) => {
    stdout += String(chunk);
    return true;
  });
  const error = vi.spyOn(process.stderr, "write").mockImplementation((chunk) => {
    stderr += String(chunk);
    return true;
  });
  process.argv = ["node", "bin.js", ...args];
  try {
    vi.resetModules();
    await import("../src/bin.js");
    return { status: Number(process.exitCode), stdout, stderr };
  } finally {
    process.argv = argv;
    process.exitCode = exitCode;
    out.mockRestore();
    error.mockRestore();
  }
}

describe("compiled CLI", () => {
  it("is installed by the bin field and starts with a shebang", () => {
    expect(existsSync(bin)).toBe(true);
    expect(readFileSync(bin, "utf8").startsWith("#!/usr/bin/env node\n")).toBe(true);
  });

  it("talks to a stdio server over its stdin and waits for the reply", async () => {
    const server = join(root, "test", "fixtures", "echo-server.mjs");
    const args = ["call", "echo", "--args", '{"text":"hello"}', "--", process.execPath, server];
    const r = await cli(args);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toBe("hello\n");
  });

  it("exits 2 on an unknown command", async () => {
    const r = await cli(["bogus"]);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toContain("Unknown command");
  });

  it("runs from the source entry point", async () => {
    const server = join(root, "test", "fixtures", "echo-server.mjs");
    const ok = await entry([
      "call",
      "echo",
      "--args",
      '{"text":"hi"}',
      "--",
      process.execPath,
      server,
    ]);
    expect(ok.status, ok.stderr).toBe(0);
    expect(ok.stdout).toBe("hi\n");
    const bad = await entry(["bogus"]);
    expect(bad.status).toBe(2);
    expect(bad.stderr).toContain("Unknown command");
  });
});
