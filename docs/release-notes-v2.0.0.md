# Release Notes v2.0.0

## Highlights

- 20개 모듈, 1000문항의 자체 생성 반복형 문제은행 추가
- 기존 공개자료 메타데이터 유지
- 정적 웹앱을 `manifest + question-packs` 구조로 개편
- 25문항/50문항 모의 테스트, 오답 복습, 반복팩, 즐겨찾기 추가
- 오프라인 Android WebView 앱 프로젝트 추가
- signed `release APK` 빌드 가능 상태로 정리

## Data

- `data/modules.json`
- `data/question-bank-manifest.json`
- `data/question-packs/*.json`

## App

- 모듈별 개념 요약
- 시험 축 필터
- 단계별 필터
- 약점 우선 이동
- 모의 테스트 기록 저장
- source library 유지

## Android

- 패키지명: `io.github.cys123431shipit.securitystudycorpus`
- 앱 이름: `Security Study Corpus`
- `WebViewAssetLoader` 기반 오프라인 자산 로딩
- release signing 지원

## Verification

- 데이터 검증 스크립트 통과
- 웹앱 JS 문법 검사 통과
- Android `assembleRelease` 성공
