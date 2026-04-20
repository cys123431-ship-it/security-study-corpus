import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const distRoot = path.join(root, "dist");
const appRoot = path.join(distRoot, "security-study-corpus");

const copies = [
  "index.html",
  "README.md",
  "package.json",
  "server.js",
  "data",
  "docs",
  "static"
];

fs.rmSync(appRoot, { recursive: true, force: true });
fs.mkdirSync(appRoot, { recursive: true });

for (const item of copies) {
  const source = path.join(root, item);
  const target = path.join(appRoot, item);
  fs.cpSync(source, target, { recursive: true });
}

const drills = JSON.parse(fs.readFileSync(path.join(root, "data", "concept-drills.json"), "utf8"));
const pathData = JSON.parse(fs.readFileSync(path.join(root, "data", "concept-learning-path.json"), "utf8"));
const publicTracks = JSON.parse(fs.readFileSync(path.join(root, "data", "public-service-tracks.json"), "utf8"));
const securityExams = JSON.parse(fs.readFileSync(path.join(root, "data", "security-exams.json"), "utf8"));

const manifest = {
  app_name: "security-study-corpus",
  version: "1.0.0",
  built_at: new Date().toISOString(),
  counts: {
    stages: pathData.stages.length,
    concepts: pathData.concepts.length,
    drills: drills.drills.length,
    public_service_tracks: publicTracks.tracks.length,
    security_exams: securityExams.exams.length
  }
};

fs.writeFileSync(path.join(appRoot, "release-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");
console.log(`Release build created at ${appRoot}`);
