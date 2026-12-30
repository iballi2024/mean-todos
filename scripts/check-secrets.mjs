// Looks for secrets before they reach Git, or finds ones that already did.
//
//   node scripts/check-secrets.mjs --staged      what `git commit` is about to save (the pre-commit hook)
//   node scripts/check-secrets.mjs --history     every line ever added, in every commit on every branch
//   node scripts/check-secrets.mjs <files...>    these files, as they are on disk
//
// Exit code 0: nothing found. 1: something found (the commit is stopped). 2: it couldn't run.
//
// A line that really must contain something that looks like a secret (a documented fake,
// a test) can end with the comment   secret-scan: allow
// Every such line is a decision someone made on purpose, and a reviewer can see it.
//
// This catches the common mistakes, not every possible secret. GitHub's push protection
// and the CI pipeline (lesson 4) are the next nets.
import { execFileSync } from "node:child_process";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

// ---------- File names that are secrets whatever they contain ----------
export function checkFileName(file) {
    const name = path.posix.basename(file.replaceAll("\\", "/"));
    if (name === ".env") return "a .env file";
    if (name.startsWith(".env.") && !name.endsWith(".example")) return "a .env file";
    if (/\.(pem|key|p12|pfx)$/i.test(name)) return "a key or certificate file";
    if (/^id_(rsa|dsa|ecdsa|ed25519)$/.test(name)) return "an SSH private key";
    return null;
}

// ---------- Lines that contain secrets ----------
const SECRET_NAME = /^\s*(?:export\s+)?([A-Z0-9_]*(?:SECRET|PASSWORD|PASSWD|TOKEN|API_KEY|PRIVATE_KEY)[A-Z0-9_]*)\s*=\s*(.*)$/;

// Empty, a <placeholder>, or a ${VARIABLE} taken from somewhere else: not a secret
function isPlaceholder(value) {
    const v = value.trim().replace(/^["']|["']$/g, "");
    return v === "" || v.startsWith("<") || v.startsWith("${") || v.startsWith("$(");
}

const RULES = [
    {
        name: "private key",
        test: (line) => /-----BEGIN [A-Z ]*PRIVATE KEY-----/.exec(line)?.[0],
    },
    {
        name: "database address with a password",
        test: (line) => {
            const m = /mongodb(?:\+srv)?:\/\/[^:@/\s]+:([^@/\s]+)@/.exec(line);
            return m && !isPlaceholder(m[1]) ? m[1] : undefined;
        },
    },
    {
        name: "GitHub token",
        test: (line) => /\b(?:gh[pousr]_[A-Za-z0-9]{36,}|github_pat_[A-Za-z0-9_]{60,})\b/.exec(line)?.[0],
    },
    {
        name: "AWS access key",
        test: (line) => /\bAKIA[0-9A-Z]{16}\b/.exec(line)?.[0],
    },
    {
        name: "secret setting with a value",
        test: (line) => {
            const m = SECRET_NAME.exec(line);
            return m && !isPlaceholder(m[2].replace(/(?:^|\s+)#.*$/, "")) ? m[2].trim() : undefined;
        },
    },
];

// Never print a secret in full, not even in a warning: terminals and CI logs are saved
function mask(value) {
    return value.length <= 6 ? "***" : `${value.slice(0, 4)}…(${value.length} characters)`;
}

export function scanText(file, text) {
    const findings = [];
    const lines = text.split(/\r?\n/);
    lines.forEach((line, index) => {
        if (line.includes("secret-scan: allow")) return;
        for (const rule of RULES) {
            const found = rule.test(line);
            if (found) {
                findings.push({ file, line: index + 1, rule: rule.name, value: mask(found) });
                break; // one finding per line is enough
            }
        }
    });
    return findings;
}

export function scanFile(file, buffer) {
    const nameProblem = checkFileName(file);
    if (nameProblem) return [{ file, line: 0, rule: nameProblem, value: "the whole file" }];
    if (buffer.subarray(0, 8000).includes(0)) return []; // binary: images, fonts
    return scanText(file, buffer.toString("utf8"));
}

// ---------- Where the text comes from ----------
function git(args, cwd) {
    return execFileSync("git", args, { cwd, maxBuffer: 256 * 1024 * 1024 });
}

// What's STAGED, read from Git's index, not from the disk: `git add` then edit the
// file, and the commit still saves the version you added. That's the one to check.
export function scanStaged(cwd = process.cwd()) {
    const names = git(["diff", "--cached", "--name-only", "-z", "--diff-filter=ACMR"], cwd)
        .toString("utf8")
        .split("\0")
        .filter(Boolean);
    return names.flatMap((file) => scanFile(file, git(["show", `:${file}`], cwd)));
}

// Every line ADDED by every commit, on every branch. Deleting a file in a later commit
// doesn't remove it from here: that's the whole point of section 5 of the lesson.
export function scanHistory(cwd = process.cwd()) {
    const log = git(["log", "--all", "-p", "--no-color", "--no-ext-diff", "--unified=0", "--format=%x00%h"], cwd).toString("utf8");
    const findings = [];
    for (const chunk of log.split("\0").filter(Boolean)) {
        const commit = chunk.slice(0, chunk.indexOf("\n"));
        let file = null;
        let lineNo = 0;
        for (const line of chunk.split("\n")) {
            const header = /^\+\+\+ b\/(.*)$/.exec(line);
            const hunk = /^@@ -\d+(?:,\d+)? \+(\d+)/.exec(line);
            if (header) {
                file = header[1];
                const nameProblem = checkFileName(file);
                if (nameProblem) findings.push({ file, line: 0, rule: nameProblem, value: "the whole file", commit });
            } else if (line.startsWith("+++ ")) {
                file = null; // +++ /dev/null: the file was deleted in this commit
            } else if (hunk) {
                lineNo = Number(hunk[1]);
            } else if (file && line.startsWith("+")) {
                for (const finding of scanText(file, line.slice(1))) findings.push({ ...finding, line: lineNo, commit });
                lineNo++;
            }
        }
    }
    return findings;
}

// ---------- Command line ----------
function report(findings, where) {
    if (findings.length === 0) {
        console.log(`check-secrets: nothing found in ${where}.`);
        return 0;
    }
    console.error(`check-secrets: ${findings.length} possible secret(s) in ${where}:\n`);
    for (const f of findings) {
        const at = f.line ? `${f.file}:${f.line}` : f.file;
        console.error(`  ${f.commit ? `${f.commit}  ` : ""}${at}  ${f.rule}  ${f.value}`);
    }
    console.error(
        where === "the staged files"
            ? "\nThe commit was stopped. Remove the secret, or unstage the file (git restore --staged <file>).\nA real secret that was already pushed must be CHANGED: see lesson 1, section 5."
            : "\nA real secret found here must be CHANGED (rotated), wherever it's used. See lesson 1, section 5.",
    );
    return 1;
}

function main(args) {
    if (args[0] === "--staged") return report(scanStaged(), "the staged files");
    if (args[0] === "--history") return report(scanHistory(), "the history");
    if (args.length > 0) return report(args.flatMap((file) => scanFile(file, readFileSync(file))), "those files");
    console.error("Usage: check-secrets.mjs --staged | --history | <files...>");
    return 2;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
    try {
        process.exitCode = main(process.argv.slice(2));
    } catch (error) {
        console.error(`check-secrets couldn't run: ${error.message}`);
        process.exitCode = 2;
    }
}
