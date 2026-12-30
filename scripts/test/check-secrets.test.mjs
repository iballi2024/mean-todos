// Tests for the secret scanner. Run (from the app folder):  npm run test:scripts
//
// The fake secrets are glued together at run time ("gh" + "p_" ...), so this file
// doesn't contain them, and doesn't trip the scanner it tests.
import { describe, it, before, after } from "node:test";
import assert from "node:assert/strict";
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { checkFileName, scanText } from "../check-secrets.mjs";

const SCANNER = fileURLToPath(new URL("../check-secrets.mjs", import.meta.url));
const FAKE = {
    githubToken: "gh" + "p_" + "A1b2C3d4E5".repeat(4),
    awsKey: "AK" + "IA" + "ABCDEFGHIJKLMNOP",
    jwtLine: "JWT_SECRET" + "=" + "k3y-that-was-never-meant-to-be-public-0123",
    mongoLine: "MONGODB_URI=mongodb+srv://todo-app:" + "Hunter2-real" + "@cluster0.example.mongodb.net",
    privateKey: "-----BEGIN " + "OPENSSH PRIVATE KEY-----",
};

describe("1. File names", () => {
    it("blocks .env files, whatever is in them", () => {
        for (const name of [".env", ".env.production", ".env.staging", "server/.env.local"]) {
            assert.equal(checkFileName(name), "a .env file", name);
        }
    });

    it("allows the documented examples", () => {
        assert.equal(checkFileName(".env.production.example"), null);
        assert.equal(checkFileName(".env.example"), null);
    });

    it("blocks keys and certificates", () => {
        for (const name of ["server.key", "certs/site.pem", "id_ed25519", "id_rsa", "bundle.p12"]) {
            assert.ok(checkFileName(name), name);
        }
        assert.equal(checkFileName("id_ed25519.pub"), null); // a PUBLIC key is meant to be shared
    });

    it("leaves ordinary files alone", () => {
        for (const name of ["server/app.js", "README.md", "package.json", "keyboard.ts"]) {
            assert.equal(checkFileName(name), null, name);
        }
    });
});

describe("2. Lines", () => {
    it("finds each kind of secret", () => {
        const rules = Object.values(FAKE).map((line) => scanText("x", line)[0]?.rule);
        assert.deepEqual(rules, [
            "GitHub token",
            "AWS access key",
            "secret setting with a value",
            "database address with a password",
            "private key",
        ]);
    });

    it("never prints the secret itself", () => {
        const [finding] = scanText("x", FAKE.githubToken);
        assert.ok(!finding.value.includes(FAKE.githubToken.slice(4)));
        assert.match(finding.value, /characters/);
    });

    it("reports the line number", () => {
        const [finding] = scanText(".env.example", `# settings\nPORT=8080\n${FAKE.jwtLine}\n`);
        assert.equal(finding.line, 3);
    });

    it("ignores empty settings and placeholders", () => {
        const text = [
            "JWT_SECRET=",
            "JWT_SECRET=   # make one with node -e ...",
            "MONGODB_URI=mongodb+srv://todo-app:<password>@cluster0.example.mongodb.net",
            "MONGODB_URI=mongodb://127.0.0.1:27017",
            "GITHUB_TOKEN=${{ secrets.GITHUB_TOKEN }}",
            "API_TOKEN=<from the host's settings page>",
        ].join("\n");
        assert.deepEqual(scanText("x", text), []);
    });

    it("ignores code that only mentions secrets", () => {
        const text = [
            'const jwtSecret = env.JWT_SECRET;',
            'if (!jwtSecret) fail("JWT_SECRET is not set");',
            'body: { username: "ada", password: "correct-horse-battery" },',
        ].join("\n");
        assert.deepEqual(scanText("x", text), []);
    });

    it("lets a line opt out on purpose", () => {
        assert.deepEqual(scanText("x", `${FAKE.jwtLine}  # secret-scan: allow (documented fake)`), []);
    });
});

// The real thing: a throwaway Git repository, the scanner run as the hook would run it
describe("3. In a Git repository", () => {
    let repo;
    const git = (...args) => execFileSync("git", ["-c", "user.name=Test", "-c", "user.email=test@example.invalid", ...args], { cwd: repo });
    const scan = (mode) => spawnSync(process.execPath, [SCANNER, mode], { cwd: repo, encoding: "utf8" });

    before(() => {
        repo = mkdtempSync(path.join(os.tmpdir(), "check-secrets-"));
        git("init", "-q", "-b", "main");
    });
    after(() => rmSync(repo, { recursive: true, force: true }));

    it("passes clean staged files", () => {
        writeFileSync(path.join(repo, "app.js"), "console.log('hi');\n");
        git("add", "app.js");
        const result = scan("--staged");
        assert.equal(result.status, 0, result.stderr);
    });

    it("stops a staged secret, and names the file and line", () => {
        writeFileSync(path.join(repo, "settings.txt"), `PORT=8080\n${FAKE.jwtLine}\n`);
        git("add", "settings.txt");
        const result = scan("--staged");
        assert.equal(result.status, 1);
        assert.match(result.stderr, /settings\.txt:2 {2}secret setting with a value/);
    });

    it("checks what was STAGED, not what's on disk", () => {
        // Clean the file on disk but don't `git add` it: the commit would still save the secret
        writeFileSync(path.join(repo, "settings.txt"), "PORT=8080\n");
        assert.equal(scan("--staged").status, 1);
        git("add", "settings.txt");
        assert.equal(scan("--staged").status, 0);
    });

    it("finds a secret in the history after it was deleted", () => {
        writeFileSync(path.join(repo, ".env"), `${FAKE.jwtLine}\n`);
        git("add", "-f", ".env");
        git("commit", "-q", "-m", "add settings", "--no-verify");
        git("rm", "-q", ".env");
        git("commit", "-q", "-m", "remove settings", "--no-verify");

        assert.equal(scan("--staged").status, 0); // nothing staged now...
        const result = scan("--history"); // ...but the history still has it
        assert.equal(result.status, 1);
        assert.match(result.stderr, /\.env {2}a \.env file/);
        assert.match(result.stderr, /\.env:1 {2}secret setting with a value/);
    });
});
