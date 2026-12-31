// Checks a built image against the rules from lesson 2, from the outside.
//
//   node scripts/check-image.mjs mean-todos
//
// Exit code 0: every rule passes. 1: at least one fails. 2: it couldn't run (no Docker, no image).
// Lesson 4 runs it in CI on every pull request, after building the image.
import { execFileSync } from "node:child_process";

const MAX_SIZE_MB = 450;

const passesSignals = (entrypoint) => !entrypoint?.length || (entrypoint.length === 1 && entrypoint[0] === "docker-entrypoint.sh");

function docker(...args) {
    return execFileSync("docker", args, { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] }).trim();
}

// Run a shell command INSIDE a fresh container of the image, as its own user
function inside(image, script) {
    return docker("run", "--rm", "--entrypoint", "sh", image, "-c", script);
}

function check(image) {
    const [info] = JSON.parse(docker("image", "inspect", image));
    const config = info.Config;
    const env = Object.fromEntries((config.Env ?? []).map((pair) => [pair.slice(0, pair.indexOf("=")), pair.slice(pair.indexOf("=") + 1)]));
    const sizeMb = Math.round(info.Size / 1e6);

    // Files that must never be in the image. Only /app is searched: the base image
    // has its own certificates in /etc/ssl, which are public and meant to be there.
    const forbidden = inside(
        image,
        `find /app \\( -name node_modules -prune -o -name .env -o -name '.env.*' -o -name .git -o -name '*.pem' -o -name '*.key' -o -name test -o -name .angular \\) -print 2>/dev/null | grep -v '/node_modules$' || true`,
    );
    // Build tools that belong in the build stage only
    const devTools = inside(image, "ls -d /app/node_modules/@angular/cli /app/node_modules/typescript /app/node_modules/vitest 2>/dev/null || true");
    const uid = inside(image, "id -u");
    const hasApp = inside(image, "test -f /app/client/dist/browser/index.html && test -f /app/server/server.js && echo yes || echo no");

    return [
        ["runs as a user that isn't root", uid !== "0", `user id ${uid}`],
        ["NODE_ENV is production", env.NODE_ENV === "production", `NODE_ENV=${env.NODE_ENV ?? "(not set)"}`],
        ["has a health check", Boolean(config.Healthcheck?.Test?.length), config.Healthcheck ? "defined" : "none"],
        // The node images' docker-entrypoint.sh ends with `exec "$@"`: node replaces it, so node still gets the signal
        ["starts node directly (gets SIGTERM)", config.Cmd?.[0] === "node" && passesSignals(config.Entrypoint), JSON.stringify(config.Cmd)],
        ["contains the server and the built app", hasApp === "yes", hasApp === "yes" ? "both found" : "missing"],
        ["no secrets, .git, tests or caches in /app", forbidden === "", forbidden.replaceAll("\n", ", ") || "none found"],
        ["no build tools", devTools === "", devTools.replaceAll("\n", ", ") || "none found"],
        [`smaller than ${MAX_SIZE_MB} MB`, sizeMb < MAX_SIZE_MB, `${sizeMb} MB`],
    ];
}

const image = process.argv[2];
if (!image) {
    console.error("Usage: node scripts/check-image.mjs <image>");
    process.exit(2);
}

let results;
try {
    results = check(image);
} catch (error) {
    console.error(`check-image couldn't run: ${(error.stderr || error.message).toString().trim()}`);
    process.exit(2);
}

console.log(`Checking ${image}:\n`);
for (const [rule, ok, detail] of results) console.log(`  ${ok ? "✔" : "✖"} ${rule}  (${detail})`);
const failed = results.filter(([, ok]) => !ok).length;
console.log(failed ? `\n${failed} rule(s) failed.` : "\nAll rules pass.");
process.exitCode = failed ? 1 : 0;
