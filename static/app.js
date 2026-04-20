const STORAGE_KEY = "security-study-corpus-progress-v1";

const state = {
  path: null,
  drills: [],
  publicTracks: [],
  securityExams: [],
  filters: {
    stage: "all",
    concept: "all",
    exam: "all",
    reviewMode: "all"
  },
  filtered: [],
  currentQuestionId: null,
  explanationOpen: false,
  currentAnswerIndex: null,
  lastAnswerCorrect: null,
  progress: loadProgress()
};

function createEmptyProgress() {
  return {
    answers: {},
    favorites: {},
    history: []
  };
}

function loadProgress() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) {
      return createEmptyProgress();
    }
    const parsed = JSON.parse(raw);
    return {
      answers: parsed.answers ?? {},
      favorites: parsed.favorites ?? {},
      history: Array.isArray(parsed.history) ? parsed.history : []
    };
  } catch (error) {
    return createEmptyProgress();
  }
}

function saveProgress() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.progress));
}

async function loadData() {
  const [pathRes, drillsRes, publicTracksRes, securityExamsRes] = await Promise.all([
    fetch("data/concept-learning-path.json"),
    fetch("data/concept-drills.json"),
    fetch("data/public-service-tracks.json"),
    fetch("data/security-exams.json")
  ]);

  if (!pathRes.ok || !drillsRes.ok || !publicTracksRes.ok || !securityExamsRes.ok) {
    throw new Error("필수 데이터 파일을 불러오지 못했습니다.");
  }

  state.path = await pathRes.json();
  state.drills = (await drillsRes.json()).drills;
  state.publicTracks = (await publicTracksRes.json()).tracks;
  state.securityExams = (await securityExamsRes.json()).exams;
  applyFilters({ preserveCurrent: false });
}

function byId(id) {
  return document.getElementById(id);
}

function getCurrentQuestion() {
  return state.filtered.find((item) => item.id === state.currentQuestionId) ?? state.filtered[0] ?? null;
}

function getConcept(conceptId) {
  return state.path.concepts.find((item) => item.concept_id === conceptId) ?? null;
}

function getStage(stageId) {
  return state.path.stages.find((item) => item.stage_id === stageId) ?? null;
}

function getAnswerRecord(questionId) {
  return state.progress.answers[questionId] ?? {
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

function getUniqueExamNames() {
  return [...new Set(state.drills.flatMap((item) => item.exam_overlap))].sort((left, right) => left.localeCompare(right, "ko"));
}

function formatPercent(numerator, denominator) {
  if (!denominator) {
    return "0%";
  }
  return `${Math.round((numerator / denominator) * 100)}%`;
}

function getOverallStats() {
  const records = Object.values(state.progress.answers);
  const answered = records.filter((item) => item.attempts > 0).length;
  const attempts = records.reduce((sum, item) => sum + item.attempts, 0);
  const correct = records.reduce((sum, item) => sum + item.correct, 0);
  const wrong = records.reduce((sum, item) => sum + item.wrong, 0);
  const favorites = Object.keys(state.progress.favorites).length;

  return {
    answered,
    attempts,
    correct,
    wrong,
    favorites,
    accuracy: formatPercent(correct, attempts)
  };
}

function getConceptStats(conceptId) {
  const questions = state.drills.filter((item) => item.concept_id === conceptId);
  const totals = questions.reduce(
    (acc, question) => {
      const record = getAnswerRecord(question.id);
      acc.questionCount += 1;
      acc.attempts += record.attempts;
      acc.correct += record.correct;
      acc.wrong += record.wrong;
      acc.answered += record.attempts > 0 ? 1 : 0;
      return acc;
    },
    { questionCount: 0, attempts: 0, correct: 0, wrong: 0, answered: 0 }
  );

  return {
    ...totals,
    accuracy: formatPercent(totals.correct, totals.attempts),
    coverage: formatPercent(totals.answered, totals.questionCount)
  };
}

function getRecommendedConcept() {
  const ranked = state.path.concepts
    .map((concept) => ({
      concept,
      stats: getConceptStats(concept.concept_id)
    }))
    .sort((left, right) => {
      const leftScore = left.stats.answered === 0 ? -1 : left.stats.correct / Math.max(left.stats.attempts, 1);
      const rightScore = right.stats.answered === 0 ? -1 : right.stats.correct / Math.max(right.stats.attempts, 1);
      if (leftScore !== rightScore) {
        return leftScore - rightScore;
      }
      return left.concept.priority - right.concept.priority;
    });

  return ranked[0] ?? null;
}

function getQuestionScore(question) {
  const record = getAnswerRecord(question.id);
  if (record.attempts === 0) {
    return -1;
  }
  return record.correct / record.attempts;
}

function getReviewModePredicate(question) {
  const record = getAnswerRecord(question.id);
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

function sortFilteredQuestions(questions) {
  return [...questions].sort((left, right) => {
    const leftConcept = getConcept(left.concept_id);
    const rightConcept = getConcept(right.concept_id);
    const leftScore = getQuestionScore(left);
    const rightScore = getQuestionScore(right);

    if (state.filters.reviewMode === "wrong") {
      if (leftScore !== rightScore) {
        return leftScore - rightScore;
      }
    }

    if (leftConcept?.priority !== rightConcept?.priority) {
      return (leftConcept?.priority ?? 999) - (rightConcept?.priority ?? 999);
    }

    if (left.stage_id !== right.stage_id) {
      return left.stage_id.localeCompare(right.stage_id);
    }

    return left.variation - right.variation;
  });
}

function applyFilters({ preserveCurrent = true } = {}) {
  const previousQuestionId = preserveCurrent ? state.currentQuestionId : null;

  const filtered = state.drills.filter((question) => {
    const stageOk = state.filters.stage === "all" || question.stage_id === state.filters.stage;
    const conceptOk = state.filters.concept === "all" || question.concept_id === state.filters.concept;
    const examOk = state.filters.exam === "all" || question.exam_overlap.includes(state.filters.exam);
    const reviewOk = getReviewModePredicate(question);
    return stageOk && conceptOk && examOk && reviewOk;
  });

  state.filtered = sortFilteredQuestions(filtered);
  state.currentQuestionId = state.filtered.some((item) => item.id === previousQuestionId)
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
  byId("stage-count").textContent = state.path.stages.length;
  byId("concept-count").textContent = state.path.concepts.length;
  byId("question-count").textContent = state.drills.length;
  byId("answered-count").textContent = overall.answered;
  byId("accuracy-rate").textContent = overall.accuracy;
}

function renderStageFilters() {
  const root = byId("stage-filters");
  root.innerHTML = "";
  root.appendChild(
    makeButton("전체", state.filters.stage === "all", () => {
      state.filters.stage = "all";
      applyFilters();
    })
  );

  state.path.stages.forEach((stage) => {
    root.appendChild(
      makeButton(stage.title, state.filters.stage === stage.stage_id, () => {
        state.filters.stage = stage.stage_id;
        applyFilters();
      })
    );
  });
}

function renderConceptFilters() {
  const root = byId("concept-filters");
  root.innerHTML = "";
  root.appendChild(
    makeButton("전체", state.filters.concept === "all", () => {
      state.filters.concept = "all";
      applyFilters();
    })
  );

  state.path.concepts.forEach((concept) => {
    root.appendChild(
      makeButton(concept.title, state.filters.concept === concept.concept_id, () => {
        state.filters.concept = concept.concept_id;
        applyFilters();
      })
    );
  });
}

function renderExamFilters() {
  const root = byId("exam-filters");
  root.innerHTML = "";
  root.appendChild(
    makeButton("전체", state.filters.exam === "all", () => {
      state.filters.exam = "all";
      applyFilters();
    })
  );

  getUniqueExamNames().forEach((examName) => {
    root.appendChild(
      makeButton(examName, state.filters.exam === examName, () => {
        state.filters.exam = examName;
        applyFilters();
      })
    );
  });
}

function renderReviewModeFilters() {
  const root = byId("review-mode-filters");
  const modes = [
    { id: "all", label: "전체" },
    { id: "fresh", label: "새 문제" },
    { id: "wrong", label: "오답 복습" },
    { id: "favorite", label: "즐겨찾기" }
  ];

  root.innerHTML = "";
  modes.forEach((mode) => {
    root.appendChild(
      makeButton(mode.label, state.filters.reviewMode === mode.id, () => {
        state.filters.reviewMode = mode.id;
        applyFilters();
      })
    );
  });
}

function renderConceptSummary() {
  const root = byId("concept-summary");

  if (state.filters.concept === "all") {
    const recommended = getRecommendedConcept();
    if (!recommended) {
      root.innerHTML = "<p>개념 요약을 불러올 수 없습니다.</p>";
      return;
    }

    root.innerHTML = `
      <strong>전체 모드</strong>
      <p>현재는 전체 드릴을 섞어 푸는 중입니다. 가장 먼저 보강할 개념으로 <strong>${recommended.concept.title}</strong>을 추천합니다.</p>
      <p>이유: 시도 ${recommended.stats.attempts}회, 정답률 ${recommended.stats.accuracy}, 커버리지 ${recommended.stats.coverage}</p>
    `;
    return;
  }

  const concept = getConcept(state.filters.concept);
  if (!concept) {
    root.innerHTML = "<p>개념 정보를 찾을 수 없습니다.</p>";
    return;
  }

  const stats = getConceptStats(concept.concept_id);
  const goals = concept.learning_goals.map((goal) => `<li>${goal}</li>`).join("");
  const overlaps = concept.common_exams.join(", ");
  root.innerHTML = `
    <strong>${concept.title}</strong>
    <p>겹치는 시험: ${overlaps}</p>
    <p>커버리지 ${stats.coverage} · 정답률 ${stats.accuracy}</p>
    <ul>${goals}</ul>
  `;
}

function renderSidebarMetrics() {
  const wrongCount = state.filtered.filter((item) => getAnswerRecord(item.id).wrong > 0).length;
  byId("pool-count").textContent = state.filtered.length;
  byId("pool-wrong-count").textContent = wrongCount;
  byId("favorite-count").textContent = Object.keys(state.progress.favorites).length;

  const recommended = getRecommendedConcept();
  byId("recommended-focus").textContent = recommended
    ? `${recommended.concept.title} · 정답률 ${recommended.stats.accuracy} · 커버리지 ${recommended.stats.coverage}`
    : "추천 포커스를 계산할 수 없습니다.";
}

function getQuestionStatusClass(questionId) {
  const record = getAnswerRecord(questionId);
  if (record.attempts === 0) {
    return "fresh";
  }
  if (record.wrong > 0 && record.lastResult === false) {
    return "wrong";
  }
  if (record.correct > 0) {
    return "mastered";
  }
  return "fresh";
}

function getQuestionStatusLabel(questionId) {
  const record = getAnswerRecord(questionId);
  if (record.attempts === 0) {
    return "새 문제";
  }
  if (record.lastResult === false) {
    return "최근 오답";
  }
  return "최근 정답";
}

function renderQuestionList() {
  const root = byId("question-list");
  root.innerHTML = "";
  byId("pool-badge").textContent = `${state.filtered.length}문항`;

  if (!state.filtered.length) {
    root.innerHTML = "<p>현재 필터에 맞는 문제가 없습니다.</p>";
    return;
  }

  state.filtered.forEach((question, index) => {
    const concept = getConcept(question.concept_id);
    const stage = getStage(question.stage_id);
    const button = document.createElement("button");
    const statusClass = getQuestionStatusClass(question.id);
    const favoriteClass = isFavorite(question.id) ? " favorite" : "";
    button.type = "button";
    button.className = `question-chip ${statusClass}${question.id === state.currentQuestionId ? " active" : ""}${favoriteClass}`;
    button.innerHTML = `
      <span class="chip-order">${index + 1}</span>
      <div class="chip-copy">
        <strong>${concept?.title ?? question.concept_id}</strong>
        <small>${stage?.title ?? question.stage_id} · 변형 ${question.variation}</small>
      </div>
      <span class="chip-status">${getQuestionStatusLabel(question.id)}</span>
    `;
    button.addEventListener("click", () => {
      state.currentQuestionId = question.id;
      resetQuestionView();
      renderAll();
    });
    root.appendChild(button);
  });
}

function renderQuestionDetail() {
  const question = getCurrentQuestion();
  const result = byId("result-banner");
  const favoriteButton = byId("favorite-btn");

  if (!question) {
    byId("question-meta").textContent = "선택된 문제가 없습니다.";
    byId("question-prompt").textContent = "문제를 찾을 수 없습니다.";
    byId("choices").innerHTML = "";
    favoriteButton.textContent = "별표";
    result.className = "result-banner hidden";
    byId("explanation").classList.add("hidden");
    return;
  }

  const concept = getConcept(question.concept_id);
  const stage = getStage(question.stage_id);
  byId("question-meta").textContent = `${stage?.title ?? question.stage_id} · ${concept?.title ?? question.concept_id} · 변형 ${question.variation}`;
  byId("question-prompt").textContent = question.prompt;
  favoriteButton.textContent = isFavorite(question.id) ? "별표 해제" : "별표";

  result.className = "result-banner hidden";
  result.textContent = "";

  if (state.lastAnswerCorrect !== null) {
    result.className = `result-banner ${state.lastAnswerCorrect ? "success" : "fail"}`;
    result.textContent = state.lastAnswerCorrect
      ? "정답입니다. 해설을 바로 읽고 같은 개념 변형으로 이어가면 효과가 좋습니다."
      : `오답입니다. 정답은 ${question.answer_index + 1}번입니다. 바로 아래 해설에서 구분 포인트를 확인하세요.`;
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

function answerQuestion(question, selectedIndex) {
  if (state.currentAnswerIndex !== null) {
    return;
  }

  const correct = selectedIndex === question.answer_index;
  const record = getAnswerRecord(question.id);
  state.progress.answers[question.id] = {
    attempts: record.attempts + 1,
    correct: record.correct + (correct ? 1 : 0),
    wrong: record.wrong + (correct ? 0 : 1),
    lastResult: correct,
    lastAnsweredAt: new Date().toISOString()
  };

  state.progress.history.unshift({
    id: question.id,
    concept_id: question.concept_id,
    prompt: question.prompt,
    correct,
    answeredAt: new Date().toISOString()
  });
  state.progress.history = state.progress.history.slice(0, 60);

  state.currentAnswerIndex = selectedIndex;
  state.lastAnswerCorrect = correct;
  state.explanationOpen = true;
  saveProgress();
  renderAll();
}

function renderExplanation(question) {
  byId("exp-core").textContent = question.explanation.core;
  byId("exp-distinction").textContent = question.explanation.distinction;
  byId("exp-trap").textContent = question.explanation.trap;
  byId("exp-next").textContent = question.explanation.next_variation;

  const tagRoot = byId("exam-tags");
  tagRoot.innerHTML = "";
  question.exam_overlap.forEach((examName) => {
    const tag = document.createElement("span");
    tag.textContent = examName;
    tagRoot.appendChild(tag);
  });

  byId("toggle-explanation").textContent = state.explanationOpen ? "해설 숨기기" : "해설 보기";
  byId("explanation").classList.toggle("hidden", !state.explanationOpen);
}

function updateSessionCopy() {
  const total = state.filtered.length;
  const index = state.filtered.findIndex((item) => item.id === state.currentQuestionId) + 1;
  byId("session-title").textContent = total ? `드릴 세션 ${index}/${total}` : "드릴 세션";

  const parts = [];
  if (state.filters.stage !== "all") {
    parts.push(getStage(state.filters.stage)?.title ?? state.filters.stage);
  }
  if (state.filters.concept !== "all") {
    parts.push(getConcept(state.filters.concept)?.title ?? state.filters.concept);
  }
  if (state.filters.exam !== "all") {
    parts.push(state.filters.exam);
  }
  if (state.filters.reviewMode !== "all") {
    const labels = {
      fresh: "새 문제 모드",
      wrong: "오답 복습 모드",
      favorite: "즐겨찾기 모드"
    };
    parts.push(labels[state.filters.reviewMode]);
  }

  byId("session-subtitle").textContent = parts.length
    ? `${parts.join(" · ")} 기준으로 묶인 드릴입니다.`
    : "전체 개념을 섞어 푸는 기본 모드입니다.";
}

function moveQuestion(step) {
  if (!state.filtered.length) {
    return;
  }

  const currentIndex = state.filtered.findIndex((item) => item.id === state.currentQuestionId);
  const nextIndex = (currentIndex + step + state.filtered.length) % state.filtered.length;
  state.currentQuestionId = state.filtered[nextIndex].id;
  resetQuestionView();
  renderAll();
}

function moveSameConceptVariation() {
  const current = getCurrentQuestion();
  if (!current) {
    return;
  }

  const sameGroup = state.drills.filter((item) => item.repeat_group === current.repeat_group);
  const pool = sameGroup.length > 1 ? sameGroup : state.drills.filter((item) => item.concept_id === current.concept_id);
  const currentIndex = pool.findIndex((item) => item.id === current.id);
  const nextIndex = (currentIndex + 1) % pool.length;
  state.currentQuestionId = pool[nextIndex].id;
  resetQuestionView();
  renderAll();
}

function moveWeakSpot() {
  const pool = state.filtered.length ? state.filtered : state.drills;
  const weakPool = [...pool].sort((left, right) => getQuestionScore(left) - getQuestionScore(right));
  if (!weakPool.length) {
    return;
  }
  state.currentQuestionId = weakPool[0].id;
  resetQuestionView();
  renderAll();
}

function shuffleCurrentPool() {
  const shuffled = [...state.filtered];
  for (let i = shuffled.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [shuffled[i], shuffled[j]] = [shuffled[j], shuffled[i]];
  }
  state.filtered = shuffled;
  state.currentQuestionId = shuffled[0]?.id ?? null;
  resetQuestionView();
  renderAll();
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

function resetProgress() {
  if (!window.confirm("학습 기록과 즐겨찾기를 모두 지울까요?")) {
    return;
  }

  state.progress = createEmptyProgress();
  saveProgress();
  applyFilters({ preserveCurrent: false });
}

function renderProgressCards() {
  const root = byId("progress-cards");
  const overall = getOverallStats();
  const current = getCurrentQuestion();
  const currentConceptStats = current ? getConceptStats(current.concept_id) : null;

  const cards = [
    {
      label: "누적 시도",
      value: overall.attempts,
      hint: "중복 풀이 포함"
    },
    {
      label: "누적 정답",
      value: overall.correct,
      hint: "학습 기록 전체"
    },
    {
      label: "누적 오답",
      value: overall.wrong,
      hint: "오답 복습 재료"
    },
    {
      label: "현재 개념 정답률",
      value: currentConceptStats?.accuracy ?? "0%",
      hint: current ? getConcept(current.concept_id)?.title ?? "" : "선택된 문제 없음"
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
  const wrongHistory = state.progress.history.filter((item) => !item.correct).slice(0, 6);

  if (!wrongHistory.length) {
    root.innerHTML = "<p>아직 오답이 없습니다. 문제를 풀면 이곳에 최근 오답이 쌓입니다.</p>";
    return;
  }

  root.innerHTML = "";
  wrongHistory.forEach((entry) => {
    const question = state.drills.find((item) => item.id === entry.id);
    const concept = question ? getConcept(question.concept_id) : null;
    const button = document.createElement("button");
    button.type = "button";
    button.className = "note-item";
    button.innerHTML = `
      <strong>${concept?.title ?? entry.concept_id}</strong>
      <span>${question?.prompt ?? entry.prompt}</span>
    `;
    button.addEventListener("click", () => {
      state.currentQuestionId = entry.id;
      resetQuestionView();
      renderAll();
    });
    root.appendChild(button);
  });
}

function renderStudyLoopSummary() {
  const root = byId("study-loop-summary");
  const recommended = getRecommendedConcept();
  root.innerHTML = `
    <div class="loop-step">
      <strong>1</strong>
      <p>새 문제로 시작하고, 틀린 개념은 즉시 해설에서 구분 포인트를 확인합니다.</p>
    </div>
    <div class="loop-step">
      <strong>2</strong>
      <p>같은 개념 변형 버튼으로 같은 묶음을 한 번 더 풀어 기억을 박습니다.</p>
    </div>
    <div class="loop-step">
      <strong>3</strong>
      <p>오답 복습 모드에서 최근 틀린 문제만 다시 돌립니다.</p>
    </div>
    <div class="loop-step">
      <strong>4</strong>
      <p>현재 추천 포커스는 ${recommended?.concept.title ?? "없음"}입니다.</p>
    </div>
  `;
}

function renderConceptRoadmap() {
  const root = byId("concept-roadmap");
  root.innerHTML = "";

  state.path.concepts
    .slice()
    .sort((left, right) => left.priority - right.priority)
    .forEach((concept) => {
      const stats = getConceptStats(concept.concept_id);
      const card = document.createElement("article");
      card.className = "roadmap-card";
      card.innerHTML = `
        <div class="roadmap-top">
          <div>
            <span class="roadmap-priority">Priority ${concept.priority}</span>
            <h3>${concept.title}</h3>
          </div>
          <button class="inline-link" type="button">이 개념 풀기</button>
        </div>
        <p>${concept.learning_goals.join(" / ")}</p>
        <div class="roadmap-meter">
          <span>커버리지 ${stats.coverage}</span>
          <div class="meter"><div style="width:${stats.coverage}"></div></div>
        </div>
        <div class="roadmap-meter">
          <span>정답률 ${stats.accuracy}</span>
          <div class="meter warm"><div style="width:${stats.accuracy}"></div></div>
        </div>
        <div class="roadmap-tags">
          ${concept.common_exams.map((examName) => `<span>${examName}</span>`).join("")}
        </div>
      `;
      card.querySelector("button").addEventListener("click", () => {
        state.filters.concept = concept.concept_id;
        applyFilters({ preserveCurrent: false });
        window.location.hash = "#drill";
      });
      root.appendChild(card);
    });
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
      <p class="muted">${(track.subject_bundle ?? track.subject_family ?? []).join(" · ")}</p>
      <div class="card-links">${renderLinks(track.official_sources.concat(track.public_sources))}</div>
      <p class="card-note">${track.notes[0] ?? ""}</p>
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
      <p class="card-note">${exam.notes[0] ?? ""}</p>
    `;
    securityRoot.appendChild(card);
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

function renderSourceLibrary() {
  const root = byId("source-library-list");
  const entries = [];

  state.publicTracks.forEach((track) => {
    track.official_sources.forEach((source) => {
      entries.push({
        group: "공무원 · 공식",
        owner: track.display_name,
        ...source
      });
    });
    track.public_sources.forEach((source) => {
      entries.push({
        group: "공무원 · 공개",
        owner: track.display_name,
        ...source
      });
    });
  });

  state.securityExams.forEach((exam) => {
    exam.official_sources.forEach((source) => {
      entries.push({
        group: "시험군 · 공식",
        owner: exam.display_name,
        ...source
      });
    });
    exam.public_sources.forEach((source) => {
      entries.push({
        group: "시험군 · 공개",
        owner: exam.display_name,
        ...source
      });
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
  renderStageFilters();
  renderConceptFilters();
  renderExamFilters();
  renderReviewModeFilters();
  renderConceptSummary();
  renderSidebarMetrics();
  renderQuestionList();
  renderQuestionDetail();
  renderProgressCards();
  renderWrongNoteList();
  renderStudyLoopSummary();
  renderConceptRoadmap();
  renderTrackCards();
  renderSourceLibrary();
  updateSessionCopy();
}

function bindActions() {
  byId("next-btn").addEventListener("click", () => moveQuestion(1));
  byId("shuffle-btn").addEventListener("click", shuffleCurrentPool);
  byId("same-concept-btn").addEventListener("click", moveSameConceptVariation);
  byId("weakest-btn").addEventListener("click", moveWeakSpot);
  byId("favorite-btn").addEventListener("click", toggleFavoriteForCurrentQuestion);
  byId("reset-progress-btn").addEventListener("click", resetProgress);
  byId("toggle-explanation").addEventListener("click", () => {
    state.explanationOpen = !state.explanationOpen;
    renderQuestionDetail();
  });
}

async function init() {
  try {
    await loadData();
    bindActions();
    renderAll();
  } catch (error) {
    document.body.innerHTML = `
      <div style="max-width: 760px; margin: 40px auto; padding: 24px; font-family: sans-serif;">
        <h1>앱을 불러오지 못했습니다.</h1>
        <p>${error.message}</p>
        <p>브라우저에서 직접 파일을 열었을 때는 JSON fetch가 막힐 수 있습니다. 이 경우 <code>node server.js</code>로 정적 서버를 띄워주세요.</p>
      </div>
    `;
  }
}

init();
