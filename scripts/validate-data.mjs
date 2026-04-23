import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const root = process.cwd();

function readJson(relativePath) {
  const filePath = path.join(root, relativePath);
  return JSON.parse(fs.readFileSync(filePath, "utf8"));
}

function readLegacyDrills() {
  const dataDir = path.join(root, "data");
  const drillFiles = fs
    .readdirSync(dataDir)
    .filter((fileName) => /^concept-drills.*\.json$/u.test(fileName))
    .sort((left, right) => left.localeCompare(right));

  return drillFiles.flatMap((fileName) => readJson(path.join("data", fileName)).drills);
}

function readQuestionPacks() {
  const manifest = readJson("data/question-bank-manifest.json");
  return manifest.packs.map((pack) => ({
    meta: pack,
    data: readJson(pack.pack_path)
  }));
}

const pathData = readJson("data/concept-learning-path.json");
const legacyDrills = readLegacyDrills();
const publicTrackData = readJson("data/public-service-tracks.json");
const securityExamData = readJson("data/security-exams.json");
const modulesData = readJson("data/modules.json");
const questionManifest = readJson("data/question-bank-manifest.json");
const packEntries = readQuestionPacks();

const stageIds = new Set(pathData.stages.map((stage) => stage.stage_id));
const conceptIds = new Set(pathData.concepts.map((concept) => concept.concept_id));
const questionIds = new Set();
const errors = [];

for (const drill of legacyDrills) {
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

for (const track of pathData.study_tracks ?? []) {
  if (!track.title || !Array.isArray(track.concept_ids) || track.concept_ids.length === 0) {
    errors.push(`Invalid study track: ${track.track_id ?? "unknown"}`);
    continue;
  }

  for (const conceptId of track.concept_ids) {
    if (!conceptIds.has(conceptId)) {
      errors.push(`Unknown concept_id on study track ${track.track_id}: ${conceptId}`);
    }
  }
}

const moduleIds = new Set(modulesData.modules.map((module) => module.module_id));
let generatedQuestionCount = 0;
const generatedQuestionIds = new Set();

if (modulesData.total_modules !== modulesData.modules.length) {
  errors.push("modules.json total_modules mismatch");
}

if (questionManifest.total_modules !== questionManifest.packs.length) {
  errors.push("question-bank-manifest total_modules mismatch");
}

if (modulesData.total_modules !== 20) {
  errors.push(`Expected 20 modules, got ${modulesData.total_modules}`);
}

for (const moduleRecord of modulesData.modules) {
  if (!moduleRecord.title || !moduleRecord.description) {
    errors.push(`Invalid module metadata on ${moduleRecord.module_id}`);
  }

  if (!Array.isArray(moduleRecord.learning_goals) || moduleRecord.learning_goals.length < 2) {
    errors.push(`Missing learning goals on ${moduleRecord.module_id}`);
  }

  if (moduleRecord.question_count !== 50) {
    errors.push(`Expected 50 questions on ${moduleRecord.module_id}, got ${moduleRecord.question_count}`);
  }

  for (const key of ["core_definitions", "common_confusions", "memory_points", "common_traps", "related_exams"]) {
    if (!Array.isArray(moduleRecord.concept_summary?.[key]) || moduleRecord.concept_summary[key].length === 0) {
      errors.push(`Missing concept_summary.${key} on ${moduleRecord.module_id}`);
    }
  }
}

for (const { meta, data } of packEntries) {
  if (!moduleIds.has(meta.module_id)) {
    errors.push(`Manifest references unknown module: ${meta.module_id}`);
  }

  if (data.module_id !== meta.module_id) {
    errors.push(`Pack module mismatch on ${meta.pack_path}`);
  }

  if (!Array.isArray(data.questions) || data.questions.length !== 50) {
    errors.push(`Pack must contain 50 questions: ${meta.pack_path}`);
    continue;
  }

  const checksum = crypto.createHash("sha256").update(JSON.stringify(data)).digest("hex");
  if (checksum !== meta.checksum) {
    errors.push(`Checksum mismatch on ${meta.pack_path}`);
  }

  const answerDistribution = [0, 0, 0, 0];

  for (const question of data.questions) {
    generatedQuestionCount += 1;
    if (generatedQuestionIds.has(question.id)) {
      errors.push(`Duplicate generated question id: ${question.id}`);
    }
    generatedQuestionIds.add(question.id);

    if (question.module_id !== meta.module_id) {
      errors.push(`Question module_id mismatch on ${question.id}`);
    }

    if (!stageIds.has(question.stage_id)) {
      errors.push(`Unknown stage_id on ${question.id}: ${question.stage_id}`);
    }

    if (!Array.isArray(question.choices) || question.choices.length !== 4) {
      errors.push(`Question must have exactly 4 choices: ${question.id}`);
    }

    if (typeof question.answer_index !== "number" || question.answer_index < 0 || question.answer_index > 3) {
      errors.push(`Invalid answer_index on ${question.id}`);
    } else {
      answerDistribution[question.answer_index] += 1;
    }

    if (question.variation < 1 || question.variation > 5) {
      errors.push(`Invalid variation on ${question.id}`);
    }

    if (!question.repeat_group) {
      errors.push(`Missing repeat_group on ${question.id}`);
    }

    if (!Array.isArray(question.exam_overlap) || question.exam_overlap.length === 0) {
      errors.push(`Missing exam_overlap on ${question.id}`);
    }

    if (!Array.isArray(question.tags) || question.tags.length === 0) {
      errors.push(`Missing tags on ${question.id}`);
    }

    if (!Array.isArray(question.source_basis) || question.source_basis.length === 0) {
      errors.push(`Missing source_basis on ${question.id}`);
    }

    for (const key of ["core", "distinction", "trap", "next_variation"]) {
      if (!question.explanation?.[key]) {
        errors.push(`Missing explanation.${key} on ${question.id}`);
      }
    }
  }

  const maxAnswers = Math.max(...answerDistribution);
  const minAnswers = Math.min(...answerDistribution);
  if (maxAnswers - minAnswers > 5) {
    errors.push(`Unbalanced answer distribution on ${meta.pack_path}`);
  }
}

if (generatedQuestionCount !== 1000) {
  errors.push(`Expected 1000 generated questions, got ${generatedQuestionCount}`);
}

if (modulesData.total_questions !== generatedQuestionCount) {
  errors.push("modules.json total_questions mismatch");
}

if (questionManifest.total_questions !== generatedQuestionCount) {
  errors.push("question-bank-manifest total_questions mismatch");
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

console.log(
  `Validated legacy ${legacyDrills.length} drills, generated ${generatedQuestionCount} questions across ${modulesData.total_modules} modules, ${publicTrackData.tracks.length} public-service tracks, and ${securityExamData.exams.length} security exams.`
);
