# ai-office-web

**AI 비서실** — 피클·메타 뮤즈·제미나이에게 지시하고 세 AI의 자동 회의를 지켜보는 정적 웹 대시보드입니다.
GitHub Pages에 그대로 올라가는 HTML/CSS/JS만 씁니다. 빌드 없음, 서버 없음.

- 주소: `https://rkddlsdhkd.github.io/ai-office-web/`
- 공개 저장소이므로 **비밀값은 절대 넣지 않습니다.** `config.js`에는 공개 값 두 개만 둡니다.

## 설정 (배포 전 2개 값)

`config.js`:

```js
window.AI_OFFICE_CONFIG = {
  GOOGLE_CLIENT_ID: "000000000000-xxxx.apps.googleusercontent.com", // 공개 값
  RELAY_URL: "https://ai-office-relay.onrender.com",                // 끝에 / 없이
};
```

1. **Google Cloud** → API 및 서비스 → 사용자 인증 정보 → OAuth 2.0 클라이언트 ID(웹 애플리케이션) 만들기
   - 승인된 JavaScript 원본: `https://rkddlsdhkd.github.io`
   - 승인된 리디렉션 URI는 필요 없습니다(GIS 버튼 방식).
2. **Render**의 릴레이 서비스에 같은 `GOOGLE_CLIENT_ID`와 `ALLOWED_EMAILS`, `ALLOWED_ORIGINS=https://rkddlsdhkd.github.io`를 넣습니다.
3. `config.js`를 채워 커밋하면 Pages에 바로 반영됩니다.

두 값이 아직 placeholder면 로그인 화면에 "설정이 필요해요" 안내가 뜹니다.

## 화면

### 🗂️ 비서실 지시
- 대상 선택: `🥒 피클` / `🎨 메타 뮤즈`
- 한 번의 질문 → 25초마다 답변 확인 → 화면에 띄우는 즉시 `ack`
- 질문은 노란 말풍선(오른쪽), 답변은 담당자 색 말풍선(왼쪽)

### 💬 에이전트 채팅방
- 28초마다 `/api/agent-chat/feed` 동기화, 말풍선 대화로 표시
- 입력창 위 토글: `💬 1회 질문` / `🤝 자동 회의`
- 자동 회의를 켜면 `3턴` / `4턴` / `6턴` / `9턴` 알약이 나오고(기본 4턴) 선택값이 `meeting_turns`로 전송됩니다.
  `3·6·9`는 메타 뮤즈 → 제미나이 → 피클 순서가 1·2·3바퀴 도는 3자 토론입니다.
  선택과 모드는 `sessionStorage`에 남아 새로고침해도 유지됩니다.
- 회의방 머리에 제미나이 상태 칩이 뜨십니다(`/healthz` 응답): 「✨ 제미나이 연결됨 — 뮤즈 → 제미나이 → 피클 3자 토론」 또는 「제미나이 키가 아직 없어 뮤즈·피클 2자로 진행해요.」
- `정리` / `되돌리기`는 **화면에서만** 동작합니다. 서버 기록은 지우지 않습니다.

### 4인 구분
| 역할 | 위치 | 색 |
| --- | --- | --- |
| 나 | 오른쪽 | `#FEE500` 노랑 |
| 피클 | 왼쪽 | 민트 |
| 메타 뮤즈 | 왼쪽 | 연보라 |
| 제미나이 ✨ | 왼쪽 | 연파랑(`--gemini`) |

- 1턴 머리말 `[자동 회의 n/m] 주제:`는 떼고 **주제 원문**만 라벨로 보여 줍니다.
- 2턴 이후 중계문은 노란 말풍선 대신 가운데 한 줄 배지
  `🤝 회의 2/4 · 피클에게 전달 중`(답변 후 `답변 완료`)로 접습니다. 제미나이 턴은 `제미나이 답변 완료`로 뜨고 답변은 연파랑 말풍선입니다.
- 메시지마다 `회의 n/N` 배지, 대기 중이면 상태줄에 `다음 답변을 기다려요…`.

## 동작 규칙

- 로그인: Google Identity Services 버튼 → `/api/auth/google` → 24시간 세션 토큰
- 토큰은 **`sessionStorage`에만** 저장(탭을 닫으면 사라짐). `localStorage`·쿠키·URL에 남기지 않습니다.
- API가 `401`을 돌려주면 즉시 로그아웃 화면으로 돌아갑니다(만료 안내 문구 표시).
- 모바일 390px까지 반응형. 다크 모드도 따라갑니다.

## 파일

```
index.html   화면 구조 (로그인 / 비서실 지시 / 에이전트 채팅방)
styles.css   말풍선·탭·모바일(390px)·다크 모드
app.js       로그인, 폴링(25초/28초), 말풍선 렌더링, 회의 배지
config.js    공개 값 2개 (GOOGLE_CLIENT_ID, RELAY_URL)
```

## 배포 방식 (중요)

이 저장소의 GitHub Pages는 **`gh-pages` 브랜치**에서 배포되고 있습니다.
(저장소를 만든 직후 `gh-pages` 브랜치를 푸시해 Pages가 자동으로 켜졌고, Pickle의 GitHub 연결에는 Pages 설정 권한이 없어 소스를 바꾸지 못했습니다.)

- 수정을 사이트에 반영: `git push origin main:gh-pages`
- 소스를 `main`으로 바꾸고 싶다면 저장소 **Settings → Pages → Source**를 `Deploy from a branch` → `main` / `/ (root)`로 바꾸면 됩니다. 그때부터는 `main` 푸시만으로 배포됩니다.

## 지금 상태

`config.js`가 아직 placeholder라 로그인 화면에 "설정이 필요해요" 안내가 표시됩니다.
Render 배포 후 `RELAY_URL`, Google OAuth 클라이언트 생성 후 `GOOGLE_CLIENT_ID`를 채워 커밋하면 바로 동작합니다.
