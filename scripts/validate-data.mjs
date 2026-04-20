import fs from "node:fs";
import path from "node:path";

const root = process.cwd();

function readJson(relativePath) {
  const filePath = path.join(root, relativePath);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

const pathData = readJson("data/concept-learning-path.json");
const drillData = readJson("data/concept-drills.json");
const publicTrackData = readJson("data/public-service-tracks.json");
const securityExamData = readJson("data/security-exams.json");

const stageIds = new Set(pathData.stages.map((stage) => stage.stage_id));
const conceptIds = new Set(pathData.concepts.map((concept) => concept.concept_id));
const questionIds = new Set();
const errors = [];

for (const drill of drillData.drills) {
  if (questionIds.has(drill.id)) {
    errors.push(`Duplicate drill id: ${drill.id}`);
  }
  questionIds.add(drill.id);

  if (!stageIds.has(drill.stage_id)) {
    errors.push(`Unknown stage_id on ${drill.id}: ${drill.stage_id}`);
  }

  if (!conceptIds.has(drill.concept_id)) {
    errors.push(`Unknown concept_id on ${drill.id}: ${drill.concept_id}`);
  }

  if (!Array.isArray(drill.choices) || drill.choices.length < 2) {
    errors.push(`Invalid choices on ${drill.id}`);
  }

  if (typeof drill.answer_index !== "number" || drill.answer_index < 0 || drill.answer_index >= drill.choices.length) {
    errors.push(`Invalid answer_index on ${drill.id}`);
  }

  for (const key of ["core", "distinction", "trap", "next_variation"]) {
    if (!drill.explanation?.[key]) {
      errors.push(`Missing explanation.${key} on ${drill.id}`);
    }
  }
}

for (const track of publicTrackData.tracks) {
  if (!track.display_name) {
    errors.push("Public-service track missing display_name");
  }

  for (const source of [...track.official_sources, ...track.public_sources]) {
    if (!source.url || !source.note) {
      errors.push(`Invalid source on track ${track.track_id}`);
    }
  }
}

for (const exam of securityExamData.exams) {
  if (!exam.display_name) {
    errors.push("Security exam missing display_name");
  }

  for (const source of [...exam.official_sources, ...exam.public_sources]) {
    if (!source.url || !source.note) {
      errors.push(`Invalid source on exam ${exam.exam_id}`);
    }
  }
}

if (errors.length) {
  console.error("Validation failed:");
  for (const error of errors) {
    console.error(`- ${error}`);
  }
  process.exit(1);
}

console.log(`Validated ${pathData.stages.length} stages, ${pathData.concepts.length} concepts, ${drillData.drills.length} drills, ${publicTrackData.tracks.length} public-service tracks, ${securityExamData.exams.length} security exams.`);
