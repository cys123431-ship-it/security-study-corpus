# Security Study Corpus

`2026-04-22` 기준으로 만든 `보안기사 이상 1000제 + 공무원 정보보호론/CPPG 겹침 학습 + 오프라인 Android APK` 프로젝트입니다.

핵심 방향은 두 가지입니다.

1. 기존에 정리해 둔 `공개 기출/공개자료 메타데이터`는 그대로 보존합니다.
2. 그 위에 `자체 생성 20개 모듈 x 50문항 = 1000문항`의 반복형 문제은행을 추가합니다.

## 포함 내용

- `data/modules.json`
  - 20개 모듈 메타데이터
  - 학습 목표
  - 모듈별 개념 요약
- `data/question-bank-manifest.json`
  - 전체 문제은행 버전
  - 팩 목록
  - 카운트와 checksum
  - 기존 공개자료 보존 안내
- `data/question-packs/*.json`
  - 모듈별 50문항
  - `정의 2 + 구분 2 + 적용 1` 구조
- `data/public-service-tracks.json`
  - 공무원 정보보호론 계열 공개자료 메타데이터
- `data/security-exams.json`
  - 정보보안기사, 산업기사, CPPG, ISRM, TOLIS 메타데이터
- `index.html`, `static/*`
  - 정적 웹 학습 앱
- `android/*`
  - 오프라인 WebView Android 앱 프로젝트

## 문제 설계 원칙

- 전 문항은 `자체 생성`입니다.
- 형식은 전부 `객관식 4지선다`입니다.
- 각 반복 그룹은 `정의형 -> 정의 확인 -> 구분형 -> 구분 확인 -> 상황 적용형`으로 구성됩니다.
- 해설은 전부 `core / distinction / trap / next_variation` 구조를 가집니다.
- 난도는 `foundation / intermediate / advanced / expert`로 부여됩니다.

## 웹앱 실행

```bash
node server.js
```

브라우저에서 `http://127.0.0.1:8123`

## 데이터 재생성

```bash
node scripts/generate-question-bank.mjs
```

## 검증

```bash
node scripts/validate-data.mjs
```

## 릴리즈 빌드

```bash
node scripts/build-release.mjs
```

결과물은 `dist/security-study-corpus`에 생성됩니다.

## Android APK 빌드

필수:

- JDK 17
- Android SDK Platform 35
- Android Build-Tools 34.0.0

프로젝트에는 다음 파일이 포함됩니다.

- `android/keystore.properties.example`
- `android/gradlew`, `android/gradlew.bat`

로컬 빌드 예시:

```bash
cd android
gradlew.bat assembleRelease
```

APK 출력:

```text
android/app/build/outputs/apk/release/app-release.apk
```

## 메모

- `android/keystore.properties` 와 `android/local.properties` 는 로컬 전용 파일이며 커밋하지 않습니다.
- Windows에서 프로젝트 경로에 비 ASCII 문자가 있어도 빌드되도록 `android.overridePathCheck=true` 를 사용합니다.
- 기존 `concept-drills*.json` 데이터는 삭제하지 않고 레거시 드릴로 보존합니다.
