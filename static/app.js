const STORAGE_KEY = "security-study-corpus-progress-v2";

const STAGE_META = {
  stage_1: { id: "stage_1", title: "1단계 개념 고정" },
  stage_2: { id: "stage_2", title: "2단계 구분 훈련" },
  stage_3: { id: "stage_3", title: "3단계 상황 적용" }
};

const state = {
  modulesData: null,
  questionManifest: null,
  publicTracks: [],
  securityExams: [],
  moduleIndex: new Map(),
  packCache: new Map(),
  questionIndex: new Map(),
  filters: {
    module: "all",
    stage: "all",
    exam: "all",
    reviewMode: "all",
    repeatGroup: null
  },
  filtered: [],
  currentQuestionId: null,
  explanationOpen: false,
  currentAnswerIndex: null,
  lastAnswerCorrect: null,
  mockSession: null,
  progress: loadProgress()
};

function createEmptyProgress() {
  return {
    version: 2,
    answers: {},
    favorites: {},
    history: [],
    mock_history: []
  };
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      const legacy = localStorage.getItem("security-study-corpus-progress-v1");
      if (!legacy) {
        return createEmptyProgress();
      }

      const parsedLegacy = JSON.parse(legacy);
      return {
        version: 2,
        answers: parsedLegacy.answers ?? {},
        favorites: parsedLegacy.favorites ?? {},
        history: Array.isArray(parsedLegacy.history) ? parsedLegacy.history : [],
        mock_history: []
      };
    }

    const parsed = JSON.parse(raw);
    return {
      version: 2,
      answers: parsed.answers ?? {},
      favorites: parsed.favorites ?? {},
      history: Array.isArray(parsed.history) ? parsed.history : [],
      mock_history: Array.isArray(parsed.mock_history) ? parsed.mock_history : []
    };
  } catch (error) {
    return createEmptyProgress();
  }
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
}

async function loadJson(url) {
  const response = await fetch(url);
  if (!response.ok) {
    throw new Error(`필수 파일을 불러오지 못했습니다: ${url}`);
  }
  return response.json();
}

async function loadData() {
  const [modulesData, questionManifest, publicTracks, securityExams] = await Promise.all([
    loadJson("data/modules.json"),
    loadJson("data/question-bank-manifest.json"),
    loadJson("data/public-service-tracks.json"),
    loadJson("data/security-exams.json")
  ]);

  state.modulesData = modulesData;
  state.questionManifest = questionManifest;
  state.publicTracks = publicTracks.tracks;
  state.securityExams = securityExams.exams;
  state.moduleIndex = new Map(modulesData.modules.map((module) => [module.module_id, module]));

  await ensureLoadedModuleIds(getSelectedModuleIds());
  await applyFilters({ preserveCurrent: false, finishMock: false });
}

function byId(id) {
  return document.getElementById(id);
}

function getSelectedModuleIds() {
  if (!state.modulesData) {
    return [];
  }
  if (state.filters.module === "all") {
    return state.modulesData.modules.map((module) => module.module_id);
  }
  return [state.filters.module];
}

function getPackMeta(moduleId) {
  return state.questionManifest.packs.find((pack) => pack.module_id === moduleId) ?? null;
}

async function ensureLoadedModuleIds(moduleIds) {
  const tasks = moduleIds
    .filter((moduleId) => !state.packCache.has(moduleId))
    .map(async (moduleId) => {
      const packMeta = getPackMeta(moduleId);
      if (!packMeta) {
        throw new Error(`문제팩 메타데이터를 찾지 못했습니다: ${moduleId}`);
      }
      const pack = await loadJson(packMeta.pack_path);
      state.packCache.set(moduleId, pack.questions);
      pack.questions.forEach((question) => {
        state.questionIndex.set(question.id, question);
      });
    });

  await Promise.all(tasks);
}

function getAllQuestions() {
  return [...state.questionIndex.values()];
}

function getQuestionById(questionId) {
  return state.questionIndex.get(questionId) ?? null;
}

function getModule(moduleId) {
  return state.moduleIndex.get(moduleId) ?? null;
}

function getCurrentQuestion() {
  const pool = getWorkingPool();
  return pool.find((question) => question.id === state.currentQuestionId) ?? pool[0] ?? null;
}

function getWorkingPool() {
  if (state.mockSession) {
    return state.mockSession.questionIds.map((questionId) => getQuestionById(questionId)).filter(Boolean);
  }
  return state.filtered;
}

function getQuestionRecord(questionId) {
  return state.progress.answers[questionId] ?? {
    module_id: getQuestionById(questionId)?.module_id ?? null,
    attempts: 0,
    correct: 0,
    wrong: 0,
    lastResult: null,
    lastAnsweredAt: null
  };
}

function isFavorite(questionId) {
  return Boolean(state.progress.favorites[questionId]);
}

function formatPercent(numerator, denominator) {
  if (!denominator) {
    return "0%";
  }
  return `${Math.round((numerator / denominator) * 100)}%`;
}

function getOverallStats() {
  const records = Object.values(state.progress.answers);
  const answered = records.filter((record) => record.attempts > 0).length;
  const attempts = records.reduce((sum, record) => sum + record.attempts, 0);
  const correct = records.reduce((sum, record) => sum + record.correct, 0);

  return {
    answered,
    attempts,
    correct,
    wrong: attempts - correct,
    favorites: Object.keys(state.progress.favorites).length,
    accuracy: formatPercent(correct, attempts)
  };
}

function getModuleStats(moduleId) {
  const questions = getAllQuestions().filter((question) => question.module_id === moduleId);
  const totals = questions.reduce(
    (accumulator, question) => {
      const record = getQuestionRecord(question.id);
      accumulator.questions += 1;
      accumulator.answered += record.attempts > 0 ? 1 : 0;
      accumulator.attempts += record.attempts;
      accumulator.correct += record.correct;
      accumulator.wrong += record.wrong;
      return accumulator;
    },
    { questions: 0, answered: 0, attempts: 0, correct: 0, wrong: 0 }
  );

  return {
    ...totals,
    coverage: formatPercent(totals.answered, totals.questions),
    accuracy: formatPercent(totals.correct, totals.attempts)
  };
}

function getRecommendedModule() {
  return state.modulesData.modules
    .map((module) => ({ module, stats: getModuleStats(module.module_id) }))
    .sort((left, right) => {
      const leftScore = left.stats.attempts ? left.stats.correct / left.stats.attempts : -1;
      const rightScore = right.stats.attempts ? right.stats.correct / right.stats.attempts : -1;
      const leftCoverage = left.stats.questions ? left.stats.answered / left.stats.questions : 0;
      const rightCoverage = right.stats.questions ? right.stats.answered / right.stats.questions : 0;
      if (leftScore !== rightScore) {
        return leftScore - rightScore;
      }
      if (leftCoverage !== rightCoverage) {
        return leftCoverage - rightCoverage;
      }
      return left.module.order - right.module.order;
    })[0];
}

function getQuestionScore(question) {
  const record = getQuestionRecord(question.id);
  if (!record.attempts) {
    return -1;
  }
  return record.correct / record.attempts;
}

function matchesReviewMode(question) {
  const record = getQuestionRecord(question.id);
  switch (state.filters.reviewMode) {
    case "fresh":
      return record.attempts === 0;
    case "wrong":
      return record.wrong > 0;
    case "favorite":
      return isFavorite(question.id);
    default:
      return true;
  }
}

function matchesFilters(question) {
  const stageOk = state.filters.stage === "all" || question.stage_id === state.filters.stage;
  const examOk = state.filters.exam === "all" || question.exam_overlap.includes(state.filters.exam);
  const reviewOk = matchesReviewMode(question);
  const repeatGroupOk = !state.filters.repeatGroup || question.repeat_group === state.filters.repeatGroup;
  return stageOk && examOk && reviewOk && repeatGroupOk;
}

function sortQuestions(questions) {
  return [...questions].sort((left, right) => {
    const leftModule = getModule(left.module_id);
    const rightModule = getModule(right.module_id);

    if ((leftModule?.order ?? 999) !== (rightModule?.order ?? 999)) {
      return (leftModule?.order ?? 999) - (rightModule?.order ?? 999);
    }

    if (left.repeat_group !== right.repeat_group) {
      return left.repeat_group.localeCompare(right.repeat_group, "ko");
    }

    return left.variation - right.variation;
  });
}

async function applyFilters({ preserveCurrent = true, finishMock = true } = {}) {
  if (finishMock && state.mockSession) {
    finishMockSession("filter-change");
  }

  const previousQuestionId = preserveCurrent ? state.currentQuestionId : null;
  await ensureLoadedModuleIds(getSelectedModuleIds());

  const selectedModules = new Set(getSelectedModuleIds());
  const pool = getAllQuestions().filter((question) => selectedModules.has(question.module_id));
  state.filtered = sortQuestions(pool.filter(matchesFilters));
  state.currentQuestionId = state.filtered.some((question) => question.id === previousQuestionId)
    ? previousQuestionId
    : state.filtered[0]?.id ?? null;
  resetQuestionView();
  renderAll();
}

function resetQuestionView() {
  state.explanationOpen = false;
  state.currentAnswerIndex = null;
  state.lastAnswerCorrect = null;
}

function randomize(array) {
  const copy = [...array];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const swapIndex = Math.floor(Math.random() * (index + 1));
    [copy[index], copy[swapIndex]] = [copy[swapIndex], copy[index]];
  }
  return copy;
}

function startMockSession(size) {
  const basePool = state.filtered.length ? state.filtered : getAllQuestions();
  const shuffled = randomize(basePool);
  const picked = shuffled.slice(0, Math.min(size, shuffled.length));
  if (!picked.length) {
    return;
  }

  state.mockSession = {
    startedAt: new Date().toISOString(),
    size: picked.length,
    questionIds: picked.map((question) => question.id),
    results: {}
  };
  state.currentQuestionId = state.mockSession.questionIds[0];
  resetQuestionView();
  renderAll();
}

function finishMockSession(reason = "manual") {
  if (!state.mockSession) {
    return;
  }

  const resultEntries = Object.entries(state.mockSession.results);
  const correct = resultEntries.filter(([, value]) => value === true).length;
  const wrong = resultEntries.filter(([, value]) => value === false).length;
  const unanswered = state.mockSession.questionIds.length - resultEntries.length;

  state.progress.mock_history.unshift({
    started_at: state.mockSession.startedAt,
    finished_at: new Date().toISOString(),
    size: state.mockSession.size,
    correct,
    wrong,
    unanswered,
    reason,
    modules: [...new Set(state.mockSession.questionIds.map((questionId) => getQuestionById(questionId)?.module_id).filter(Boolean))]
  });
  state.progress.mock_history = state.progress.mock_history.slice(0, 20);
  saveProgress();

  state.mockSession = null;
}

function makeButton(label, active, onClick) {
  const button = document.createElement("button");
  button.type = "button";
  button.className = `filter-btn${active ? " active" : ""}`;
  button.textContent = label;
  button.addEventListener("click", onClick);
  return button;
}

function renderStats() {
  const overall = getOverallStats();
  const sourceCount = state.publicTracks.reduce((sum, track) => sum + track.official_sources.length + track.public_sources.length, 0)
    + state.securityExams.reduce((sum, exam) => sum + exam.official_sources.length + exam.public_sources.length, 0);

  byId("module-count").textContent = state.modulesData.total_modules;
  byId("generated-count").textContent = state.questionManifest.total_questions;
  byId("answered-count").textContent = overall.answered;
  byId("accuracy-rate").textContent = overall.accuracy;
  byId("mock-count").textContent = state.progress.mock_history.length;
  byId("source-count").textContent = sourceCount;
}

function renderModuleFilters() {
  const root = byId("module-filters");
  root.innerHTML = "";
  root.appendChild(
    makeButton("전체", state.filters.module === "all", async () => {
      state.filters.module = "all";
      state.filters.repeatGroup = null;
      await applyFilters();
    })
  );

  state.modulesData.modules.forEach((module) => {
    root.appendChild(
      makeButton(`${module.order}. ${module.title}`, state.filters.module === module.module_id, async () => {
        state.filters.module = module.module_id;
        state.filters.repeatGroup = null;
        await applyFilters({ preserveCurrent: false });
      })
    );
  });
}

function renderStageFilters() {
  const root = byId("stage-filters");
  root.innerHTML = "";

  root.appendChild(
    makeButton("전체", state.filters.stage === "all", async () => {
      state.filters.stage = "all";
      await applyFilters();
    })
  );

  Object.values(STAGE_META).forEach((stage) => {
    root.appendChild(
      makeButton(stage.title, state.filters.stage === stage.id, async () => {
        state.filters.stage = stage.id;
        await applyFilters();
      })
    );
  });
}

function getUniqueExamNames() {
  return [...new Set(state.modulesData.modules.flatMap((module) => module.related_exams))].sort((left, right) => left.localeCompare(right, "ko"));
}

function renderExamFilters() {
  const root = byId("exam-filters");
  root.innerHTML = "";
  root.appendChild(
    makeButton("전체", state.filters.exam === "all", async () => {
      state.filters.exam = "all";
      await applyFilters();
    })
  );

  getUniqueExamNames().forEach((examName) => {
    root.appendChild(
      makeButton(examName, state.filters.exam === examName, async () => {
        state.filters.exam = examName;
        await applyFilters();
      })
    );
  });
}

function renderReviewFilters() {
  const root = byId("review-filters");
  root.innerHTML = "";
  const modes = [
    { id: "all", label: "전체" },
    { id: "fresh", label: "새 문제" },
    { id: "wrong", label: "오답 복습" },
    { id: "favorite", label: "즐겨찾기" }
  ];

  modes.forEach((mode) => {
    root.appendChild(
      makeButton(mode.label, state.filters.reviewMode === mode.id, async () => {
        state.filters.reviewMode = mode.id;
        await applyFilters();
      })
    );
  });
}

function renderMockStatus() {
  const root = byId("mock-status");
  if (!state.mockSession) {
    root.innerHTML = "<p>현재 필터를 기준으로 25문항 또는 50문항 모의 테스트를 시작할 수 있습니다.</p>";
    return;
  }

  const answered = Object.keys(state.mockSession.results).length;
  const correct = Object.values(state.mockSession.results).filter((value) => value === true).length;
  root.innerHTML = `
    <strong>모의 진행 중</strong>
    <p>${answered}/${state.mockSession.size}문항 풀이 완료 · 현재 정답 ${correct}문항</p>
    <p>필터나 반복팩을 바꾸면 현재 모의 기록이 종료 처리됩니다.</p>
  `;
}

function renderModuleSummary() {
  const root = byId("module-summary");
  if (state.filters.module === "all") {
    const recommended = getRecommendedModule();
    if (!recommended) {
      root.innerHTML = "<p>추천 모듈을 계산할 수 없습니다.</p>";
      return;
    }

    root.innerHTML = `
      <strong>전체 모드</strong>
      <p>현재 가장 먼저 보는 것이 좋은 모듈은 <strong>${recommended.module.title}</strong>입니다.</p>
      <p>커버리지 ${recommended.stats.coverage} · 정답률 ${recommended.stats.accuracy}</p>
      <p>${recommended.module.description}</p>
    `;
    return;
  }

  const module = getModule(state.filters.module);
  if (!module) {
    root.innerHTML = "<p>모듈 정보를 찾을 수 없습니다.</p>";
    return;
  }

  const summary = module.concept_summary;
  const core = summary.core_definitions.map((entry) => `<li>${entry}</li>`).join("");
  const confusions = summary.common_confusions.map((entry) => `<li>${entry}</li>`).join("");
  const memory = summary.memory_points.map((entry) => `<li>${entry}</li>`).join("");
  const traps = summary.common_traps.map((entry) => `<li>${entry}</li>`).join("");

  root.innerHTML = `
    <strong>${module.title}</strong>
    <p>${module.description}</p>
    <p>관련 시험: ${module.related_exams.join(", ")}</p>
    <p>학습 목표: ${module.learning_goals.join(" / ")}</p>
    <h3>핵심 정의</h3>
    <ul>${core}</ul>
    <h3>헷갈리는 개념 비교</h3>
    <ul>${confusions}</ul>
    <h3>암기 포인트</h3>
    <ul>${memory}</ul>
    <h3>자주 틀리는 함정</h3>
    <ul>${traps}</ul>
  `;
}

function renderQuestionList() {
  const root = byId("question-list");
  const pool = getWorkingPool();
  root.innerHTML = "";
  byId("pool-badge").textContent = `${pool.length}문항`;

  if (!pool.length) {
    root.innerHTML = "<p>현재 조건에 맞는 문제가 없습니다.</p>";
    return;
  }

  pool.forEach((question, index) => {
    const module = getModule(question.module_id);
    const button = document.createElement("button");
    const record = getQuestionRecord(question.id);
    const statusClass = record.attempts === 0 ? "fresh" : record.lastResult === false ? "wrong" : "mastered";
    button.type = "button";
    button.className = `question-chip ${statusClass}${isFavorite(question.id) ? " favorite" : ""}${question.id === state.currentQuestionId ? " active" : ""}`;
    button.innerHTML = `
      <span class="chip-order">${index + 1}</span>
      <div class="chip-copy">
        <strong>${module?.title ?? question.module_id}</strong>
        <small>${STAGE_META[question.stage_id]?.title ?? question.stage_id} · 변형 ${question.variation}</small>
      </div>
      <span class="chip-status">${record.attempts === 0 ? "새 문제" : record.lastResult === false ? "최근 오답" : "최근 정답"}</span>
    `;
    button.addEventListener("click", () => {
      state.currentQuestionId = question.id;
      resetQuestionView();
      renderAll();
    });
    root.appendChild(button);
  });
}

function renderRepeatGroupBox(question) {
  const root = byId("repeat-group-box");
  if (!question) {
    root.innerHTML = "<p>반복 그룹을 기준으로 같은 개념의 변형 문제를 연속해서 학습할 수 있습니다.</p>";
    return;
  }

  const groupQuestions = getAllQuestions()
    .filter((item) => item.repeat_group === question.repeat_group)
    .sort((left, right) => left.variation - right.variation);
  const index = groupQuestions.findIndex((item) => item.id === question.id) + 1;
  const answered = groupQuestions.filter((item) => getQuestionRecord(item.id).attempts > 0).length;

  root.innerHTML = `
    <strong>반복 그룹 ${index}/${groupQuestions.length}</strong>
    <p>${getModule(question.module_id)?.title ?? question.module_id} 안에서 같은 개념을 정의형, 구분형, 상황형으로 다시 묻는 묶음입니다.</p>
    <div class="repeat-group-metrics">
      <span>풀이 ${answered}/${groupQuestions.length}</span>
      <span>반복팩 ${state.filters.repeatGroup === question.repeat_group ? "고정 중" : "해제됨"}</span>
    </div>
  `;
}

function renderQuestionDetail() {
  const question = getCurrentQuestion();
  const result = byId("result-banner");
  const favoriteButton = byId("favorite-btn");
  const repeatButton = byId("repeat-pack-btn");

  if (!question) {
    byId("question-meta").textContent = "문제를 찾을 수 없습니다.";
    byId("question-prompt").textContent = "필터를 조정하거나 모듈을 선택하세요.";
    byId("choices").innerHTML = "";
    byId("explanation").classList.add("hidden");
    favoriteButton.textContent = "즐겨찾기";
    repeatButton.textContent = "반복팩";
    result.className = "result-banner hidden";
    renderRepeatGroupBox(null);
    return;
  }

  const module = getModule(question.module_id);
  byId("question-meta").textContent = `${module?.title ?? question.module_id} · ${STAGE_META[question.stage_id]?.title ?? question.stage_id} · ${question.difficulty}`;
  byId("question-prompt").textContent = question.prompt;
  favoriteButton.textContent = isFavorite(question.id) ? "즐겨찾기 해제" : "즐겨찾기";
  repeatButton.textContent = state.filters.repeatGroup === question.repeat_group ? "반복팩 해제" : "반복팩 고정";
  renderRepeatGroupBox(question);

  result.className = "result-banner hidden";
  result.textContent = "";
  if (state.lastAnswerCorrect !== null) {
    result.className = `result-banner ${state.lastAnswerCorrect ? "success" : "fail"}`;
    result.textContent = state.lastAnswerCorrect
      ? "정답입니다. 해설을 열고 같은 반복 그룹을 한 번 더 이어가면 개념이 더 오래 남습니다."
      : `오답입니다. 정답은 ${question.answer_index + 1}번입니다. 아래 해설에서 구분 포인트를 확인하세요.`;
  }

  const choicesRoot = byId("choices");
  choicesRoot.innerHTML = "";
  question.choices.forEach((choice, index) => {
    const button = document.createElement("button");
    const answered = state.currentAnswerIndex !== null;
    button.type = "button";
    button.className = "choice-btn";
    button.textContent = `${index + 1}. ${choice}`;

    if (answered) {
      if (index === question.answer_index) {
        button.classList.add("correct");
      }
      if (index === state.currentAnswerIndex && index !== question.answer_index) {
        button.classList.add("wrong");
      }
      button.disabled = true;
    } else {
      button.addEventListener("click", () => answerQuestion(question, index));
    }

    choicesRoot.appendChild(button);
  });

  renderExplanation(question);
}

function renderExplanation(question) {
  byId("exp-core").textContent = question.explanation.core;
  byId("exp-distinction").textContent = question.explanation.distinction;
  byId("exp-trap").textContent = question.explanation.trap;
  byId("exp-next").textContent = question.explanation.next_variation;

  const examTags = byId("exam-tags");
  examTags.innerHTML = question.exam_overlap.map((examName) => `<span>${examName}</span>`).join("");
  const sourceTags = byId("source-basis-tags");
  sourceTags.innerHTML = question.source_basis.map((source) => `<span>${source}</span>`).join("");

  byId("toggle-explanation").textContent = state.explanationOpen ? "해설 숨기기" : "해설 보기";
  byId("explanation").classList.toggle("hidden", !state.explanationOpen);
}

function answerQuestion(question, selectedIndex) {
  if (state.currentAnswerIndex !== null) {
    return;
  }

  const correct = selectedIndex === question.answer_index;
  const record = getQuestionRecord(question.id);
  state.progress.answers[question.id] = {
    module_id: question.module_id,
    attempts: record.attempts + 1,
    correct: record.correct + (correct ? 1 : 0),
    wrong: record.wrong + (correct ? 0 : 1),
    lastResult: correct,
    lastAnsweredAt: new Date().toISOString()
  };

  state.progress.history.unshift({
    id: question.id,
    module_id: question.module_id,
    prompt: question.prompt,
    correct,
    answeredAt: new Date().toISOString()
  });
  state.progress.history = state.progress.history.slice(0, 120);

  if (state.mockSession) {
    state.mockSession.results[question.id] = correct;
  }

  state.currentAnswerIndex = selectedIndex;
  state.lastAnswerCorrect = correct;
  state.explanationOpen = true;
  saveProgress();
  renderAll();
}

function updateSessionCopy() {
  const pool = getWorkingPool();
  const currentIndex = pool.findIndex((question) => question.id === state.currentQuestionId) + 1;
  const total = pool.length;

  byId("session-title").textContent = state.mockSession ? `모의 테스트 ${currentIndex}/${total}` : `학습 세션 ${currentIndex > 0 ? currentIndex : 0}/${total}`;

  const fragments = [];
  if (state.mockSession) {
    fragments.push(`${state.mockSession.size}문항 모의`);
  }
  if (state.filters.module !== "all") {
    fragments.push(getModule(state.filters.module)?.title ?? state.filters.module);
  }
  if (state.filters.stage !== "all") {
    fragments.push(STAGE_META[state.filters.stage]?.title ?? state.filters.stage);
  }
  if (state.filters.exam !== "all") {
    fragments.push(state.filters.exam);
  }
  if (state.filters.reviewMode !== "all") {
    const reviewText = {
      fresh: "새 문제 모드",
      wrong: "오답 복습 모드",
      favorite: "즐겨찾기 모드"
    };
    fragments.push(reviewText[state.filters.reviewMode]);
  }
  if (state.filters.repeatGroup) {
    fragments.push("반복팩 고정");
  }

  byId("session-subtitle").textContent = fragments.length
    ? `${fragments.join(" · ")} 기준으로 문제 풀이 중입니다.`
    : "전체 1000제를 대상으로 기본 학습 모드가 열려 있습니다.";
}

function toggleFavoriteForCurrentQuestion() {
  const question = getCurrentQuestion();
  if (!question) {
    return;
  }

  if (isFavorite(question.id)) {
    delete state.progress.favorites[question.id];
  } else {
    state.progress.favorites[question.id] = true;
  }
  saveProgress();
  renderAll();
}

function moveQuestion(step) {
  const pool = getWorkingPool();
  if (!pool.length) {
    return;
  }
  const currentIndex = pool.findIndex((question) => question.id === state.currentQuestionId);
  const nextIndex = (currentIndex + step + pool.length) % pool.length;
  state.currentQuestionId = pool[nextIndex].id;
  resetQuestionView();
  renderAll();
}

function moveSameRepeatGroup() {
  const question = getCurrentQuestion();
  if (!question) {
    return;
  }
  const pool = getWorkingPool().filter((item) => item.repeat_group === question.repeat_group);
  const targetPool = pool.length > 1 ? pool : getAllQuestions().filter((item) => item.repeat_group === question.repeat_group);
  const sorted = sortQuestions(targetPool);
  const currentIndex = sorted.findIndex((item) => item.id === question.id);
  const nextIndex = (currentIndex + 1) % sorted.length;
  state.currentQuestionId = sorted[nextIndex].id;
  resetQuestionView();
  renderAll();
}

function toggleRepeatPack() {
  const question = getCurrentQuestion();
  if (!question) {
    return;
  }
  if (state.mockSession) {
    finishMockSession("repeat-pack");
  }
  state.filters.repeatGroup = state.filters.repeatGroup === question.repeat_group ? null : question.repeat_group;
  applyFilters({ preserveCurrent: false });
}

function moveWeakSpot() {
  const pool = state.filtered.length ? state.filtered : getAllQuestions();
  if (!pool.length) {
    return;
  }
  const target = [...pool].sort((left, right) => getQuestionScore(left) - getQuestionScore(right))[0];
  state.currentQuestionId = target.id;
  resetQuestionView();
  renderAll();
}

function shuffleCurrentPool() {
  if (state.mockSession) {
    state.mockSession.questionIds = randomize(state.mockSession.questionIds);
    state.currentQuestionId = state.mockSession.questionIds[0] ?? null;
    resetQuestionView();
    renderAll();
    return;
  }

  state.filtered = randomize(state.filtered);
  state.currentQuestionId = state.filtered[0]?.id ?? null;
  resetQuestionView();
  renderAll();
}

function renderProgressCards() {
  const root = byId("progress-cards");
  const overall = getOverallStats();
  const currentQuestion = getCurrentQuestion();
  const currentModule = currentQuestion ? getModule(currentQuestion.module_id) : null;
  const currentStats = currentModule ? getModuleStats(currentModule.module_id) : null;

  const cards = [
    { label: "전체 시도", value: overall.attempts, hint: "누적 풀이 횟수" },
    { label: "전체 정답", value: overall.correct, hint: "누적 정답 수" },
    { label: "즐겨찾기", value: overall.favorites, hint: "다시 볼 문제 수" },
    {
      label: "현재 모듈 정답률",
      value: currentStats?.accuracy ?? "0%",
      hint: currentModule ? currentModule.title : "선택된 문제 없음"
    }
  ];

  root.innerHTML = cards
    .map(
      (card) => `
        <article class="progress-card">
          <span>${card.label}</span>
          <strong>${card.value}</strong>
          <small>${card.hint}</small>
        </article>
      `
    )
    .join("");
}

function renderWrongNoteList() {
  const root = byId("wrong-note-list");
  const wrongHistory = state.progress.history.filter((entry) => !entry.correct).slice(0, 6);
  if (!wrongHistory.length) {
    root.innerHTML = "<p>아직 최근 오답이 없습니다. 문제를 풀면 여기에서 약점 복습이 가능합니다.</p>";
    return;
  }

  root.innerHTML = "";
  wrongHistory.forEach((entry) => {
    const question = getQuestionById(entry.id);
    const module = question ? getModule(question.module_id) : null;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "note-item";
    button.innerHTML = `
      <strong>${module?.title ?? entry.module_id ?? "모듈 없음"}</strong>
      <span>${question?.prompt ?? entry.prompt}</span>
    `;
    button.addEventListener("click", () => {
      state.currentQuestionId = entry.id;
      resetQuestionView();
      renderAll();
      window.location.hash = "#study";
    });
    root.appendChild(button);
  });
}

function renderMockHistory() {
  const root = byId("mock-history-list");
  if (!state.progress.mock_history.length) {
    root.innerHTML = "<p>아직 모의 테스트 기록이 없습니다.</p>";
    return;
  }

  root.innerHTML = "";
  state.progress.mock_history.slice(0, 6).forEach((item) => {
    const button = document.createElement("button");
    button.type = "button";
    button.className = "note-item";
    button.innerHTML = `
      <strong>${item.size}문항 · 정답 ${item.correct} · 오답 ${item.wrong} · 미응답 ${item.unanswered}</strong>
      <span>${item.modules.map((moduleId) => getModule(moduleId)?.title ?? moduleId).join(" / ")}</span>
    `;
    button.addEventListener("click", () => {
      if (item.modules.length === 1) {
        state.filters.module = item.modules[0];
        applyFilters({ preserveCurrent: false });
        window.location.hash = "#study";
      }
    });
    root.appendChild(button);
  });
}

function renderModuleRoadmap() {
  const root = byId("module-roadmap");
  root.innerHTML = "";

  state.modulesData.modules.forEach((module) => {
    const stats = getModuleStats(module.module_id);
    const card = document.createElement("article");
    card.className = "roadmap-card";
    card.innerHTML = `
      <div class="roadmap-top">
        <div>
          <span class="roadmap-priority">Module ${String(module.order).padStart(2, "0")}</span>
          <h3>${module.title}</h3>
        </div>
        <button class="inline-link" type="button">이 모듈 열기</button>
      </div>
      <p>${module.description}</p>
      <div class="roadmap-meter">
        <span>커버리지 ${stats.coverage}</span>
        <div class="meter"><div style="width:${stats.coverage}"></div></div>
      </div>
      <div class="roadmap-meter">
        <span>정답률 ${stats.accuracy}</span>
        <div class="meter warm"><div style="width:${stats.accuracy}"></div></div>
      </div>
      <div class="roadmap-tags">${module.related_exams.map((exam) => `<span>${exam}</span>`).join("")}</div>
    `;
    card.querySelector("button").addEventListener("click", async () => {
      state.filters.module = module.module_id;
      state.filters.repeatGroup = null;
      await applyFilters({ preserveCurrent: false });
      window.location.hash = "#study";
    });
    root.appendChild(card);
  });
}

function renderLinks(links) {
  return links
    .map(
      (link) => `
        <a href="${link.url}" target="_blank" rel="noreferrer">
          <span>${link.source_type}</span>
          <strong>${link.note}</strong>
        </a>
      `
    )
    .join("");
}

function renderTrackCards() {
  const publicRoot = byId("public-track-cards");
  const securityRoot = byId("security-exam-cards");
  publicRoot.innerHTML = "";
  securityRoot.innerHTML = "";

  state.publicTracks.forEach((track) => {
    const card = document.createElement("article");
    card.className = "library-card";
    card.innerHTML = `
      <h3>${track.display_name}</h3>
      <p>${(track.levels ?? []).join(", ")}</p>
      <p>${(track.subject_bundle ?? track.subject_family ?? []).join(" · ")}</p>
      <div class="card-links">${renderLinks(track.official_sources.concat(track.public_sources))}</div>
      <p>${track.notes[0] ?? ""}</p>
    `;
    publicRoot.appendChild(card);
  });

  state.securityExams.forEach((exam) => {
    const card = document.createElement("article");
    card.className = "library-card";
    card.innerHTML = `
      <h3>${exam.display_name}</h3>
      <p>${exam.operator}</p>
      <div class="card-links">${renderLinks(exam.official_sources.concat(exam.public_sources))}</div>
      <p>${exam.notes[0] ?? ""}</p>
    `;
    securityRoot.appendChild(card);
  });
}

function renderSourceLibrary() {
  const root = byId("source-library-list");
  const entries = [];

  state.publicTracks.forEach((track) => {
    track.official_sources.forEach((source) => {
      entries.push({ group: "공무원·공식", owner: track.display_name, ...source });
    });
    track.public_sources.forEach((source) => {
      entries.push({ group: "공무원·공개", owner: track.display_name, ...source });
    });
  });

  state.securityExams.forEach((exam) => {
    exam.official_sources.forEach((source) => {
      entries.push({ group: "시험군·공식", owner: exam.display_name, ...source });
    });
    exam.public_sources.forEach((source) => {
      entries.push({ group: "시험군·공개", owner: exam.display_name, ...source });
    });
  });

  root.innerHTML = entries
    .map(
      (entry) => `
        <article class="source-row">
          <span class="source-group">${entry.group}</span>
          <div class="source-copy">
            <strong>${entry.owner}</strong>
            <p>${entry.note}</p>
          </div>
          <a href="${entry.url}" target="_blank" rel="noreferrer">열기</a>
        </article>
      `
    )
    .join("");
}

function renderAll() {
  renderStats();
  renderModuleFilters();
  renderStageFilters();
  renderExamFilters();
  renderReviewFilters();
  renderMockStatus();
  renderModuleSummary();
  renderQuestionList();
  renderQuestionDetail();
  renderProgressCards();
  renderWrongNoteList();
  renderMockHistory();
  renderModuleRoadmap();
  renderTrackCards();
  renderSourceLibrary();
  updateSessionCopy();
}

function handleKeyboardShortcut(event) {
  const target = event.target;
  if (target instanceof HTMLElement) {
    const tag = target.tagName.toLowerCase();
    if (["input", "textarea", "select"].includes(tag) || target.isContentEditable) {
      return;
    }
  }

  const question = getCurrentQuestion();
  if (!question) {
    return;
  }

  if (/^[1-4]$/u.test(event.key) && state.currentAnswerIndex === null) {
    event.preventDefault();
    answerQuestion(question, Number(event.key) - 1);
    return;
  }

  if (event.key === "Enter" || event.key.toLowerCase() === "n") {
    event.preventDefault();
    moveQuestion(1);
    return;
  }

  if (event.key.toLowerCase() === "g") {
    event.preventDefault();
    moveSameRepeatGroup();
    return;
  }

  if (event.key.toLowerCase() === "r") {
    event.preventDefault();
    toggleRepeatPack();
    return;
  }

  if (event.key.toLowerCase() === "e") {
    event.preventDefault();
    state.explanationOpen = !state.explanationOpen;
    renderQuestionDetail();
  }
}

function bindActions() {
  byId("next-btn").addEventListener("click", () => moveQuestion(1));
  byId("shuffle-btn").addEventListener("click", shuffleCurrentPool);
  byId("same-group-btn").addEventListener("click", moveSameRepeatGroup);
  byId("repeat-pack-btn").addEventListener("click", toggleRepeatPack);
  byId("weakest-btn").addEventListener("click", moveWeakSpot);
  byId("favorite-btn").addEventListener("click", toggleFavoriteForCurrentQuestion);
  byId("toggle-explanation").addEventListener("click", () => {
    state.explanationOpen = !state.explanationOpen;
    renderQuestionDetail();
  });
  byId("mock-25-btn").addEventListener("click", () => startMockSession(25));
  byId("mock-50-btn").addEventListener("click", () => startMockSession(50));
  byId("finish-mock-btn").addEventListener("click", () => {
    finishMockSession("manual");
    renderAll();
  });
  window.addEventListener("keydown", handleKeyboardShortcut);
}

function showError(message) {
  document.body.innerHTML = `
    <div style="max-width: 760px; margin: 40px auto; padding: 24px; font-family: sans-serif;">
      <h1>앱을 불러오지 못했습니다.</h1>
      <p>${message}</p>
      <p>브라우저에서 직접 파일을 열었을 때는 JSON fetch가 막힐 수 있습니다. 이 경우 <code>node server.js</code>로 로컬 서버를 띄운 뒤 접속해 주세요.</p>
    </div>
  `;
}

async function init() {
  try {
    await loadData();
    bindActions();
    renderAll();
  } catch (error) {
    showError(error.message);
  }
}

init();
