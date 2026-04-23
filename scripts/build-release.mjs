import fs from "node:fs";
import path from "node:path";

const root = process.cwd();
const distRoot = path.join(root, "dist");
const appRoot = path.join(distRoot, "security-study-corpus");
const packageJson = JSON.parse(fs.readFileSync(path.join(root, "package.json"), "utf8"));

const copies = [
  "android",
  "index.html",
  "README.md",
  "package.json",
  "server.js",
  "data",
  "docs",
  "scripts",
  "static"
];

fs.rmSync(appRoot, { recursive: true, force: true });
fs.mkdirSync(appRoot, { recursive: true });

for (const item of copies) {
  const source = path.join(root, item);
  const target = path.join(appRoot, item);
  fs.cpSync(source, target, { recursive: true });
}

for (const relativePath of [
  path.join("android", ".gradle"),
  path.join("android", "build"),
  path.join("android", "app", "build"),
  path.join("android", "local.properties"),
  path.join("android", "keystore.properties")
]) {
  fs.rmSync(path.join(appRoot, relativePath), { recursive: true, force: true });
}

const drillFiles = fs
  .readdirSync(path.join(root, "data"))
  .filter((fileName) => /^concept-drills.*\.json$/u.test(fileName))
  .sort((left, right) => left.localeCompare(right));
const drills = drillFiles.flatMap((fileName) => JSON.parse(fs.readFileSync(path.join(root, "data", fileName), "utf8")).drills);
const pathData = JSON.parse(fs.readFileSync(path.join(root, "data", "concept-learning-path.json"), "utf8"));
const modulesData = JSON.parse(fs.readFileSync(path.join(root, "data", "modules.json"), "utf8"));
const questionManifest = JSON.parse(fs.readFileSync(path.join(root, "data", "question-bank-manifest.json"), "utf8"));
const publicTracks = JSON.parse(fs.readFileSync(path.join(root, "data", "public-service-tracks.json"), "utf8"));
const securityExams = JSON.parse(fs.readFileSync(path.join(root, "data", "security-exams.json"), "utf8"));

const manifest = {
  app_name: "security-study-corpus",
  version: packageJson.version,
  built_at: new Date().toISOString(),
  counts: {
    stages: pathData.stages.length,
    concepts: pathData.concepts.length,
    study_tracks: (pathData.study_tracks ?? []).length,
    legacy_drills: drills.length,
    generated_modules: modulesData.total_modules,
    generated_questions: questionManifest.total_questions,
    generated_packs: questionManifest.packs.length,
    public_service_tracks: publicTracks.tracks.length,
    security_exams: securityExams.exams.length
  }
};

fs.writeFileSync(path.join(appRoot, "release-manifest.json"), `${JSON.stringify(manifest, null, 2)}\n`, "utf8");

const apkSource = path.join(root, "android", "app", "build", "outputs", "apk", "release", "app-release.apk");
if (fs.existsSync(apkSource)) {
  fs.copyFileSync(apkSource, path.join(appRoot, "app-release.apk"));
}

console.log(`Release build created at ${appRoot}`);
