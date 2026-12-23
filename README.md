# 버티컬 배드민턴 매칭 · 새 디자인

기존 앱과 따로 운영하는 새 디자인입니다. 아이패드 미니 가로 화면에 맞췄습니다.

| | 주소 | 구글 시트 |
|---|---|---|
| 기존 앱 | https://ebc-lang.github.io/verticalbadminton/ | 읽기, 저장 |
| **이 앱 (테스트)** | https://ebc-lang.github.io/verticalbadminton-new/ | **참가자 명단 읽기만** |

## 지금은 시트에 저장하지 않음

- **시트 불러오기**는 구글 시트의 `참가자` 탭을 실제로 읽습니다.
- 출석, 게임 기록, 진행 상태는 시트로 보내지 않고 쓰는 기기에만 둡니다. 날짜가 바뀌면 지워집니다.
- 기존 앱에서 진행 중인 게임은 가져오지 않습니다. 두 앱은 서로의 기록을 건드리지 않습니다.

저장은 두 곳에서 막고 있습니다.

1. `app.js`의 `CONFIG.APPS_SCRIPT_URL`이 비어 있음
2. `index.html`의 `Content-Security-Policy`가 Apps Script로 나가는 통신을 막음

## 저장을 켜려면

1. `app.js`의 `CONFIG.APPS_SCRIPT_URL`에 기존 앱과 같은 값을 넣습니다.
2. `index.html`의 `Content-Security-Policy` 줄을 지웁니다.

켜고 나면 기존 앱과 같은 시트의 `상태` 탭을 함께 쓰므로, **같은 날 두 앱을 함께 쓰면 진행 상태를 서로 덮어씁니다.** 한쪽만 쓰세요.

## 파일

| 파일 | 내용 |
|---|---|
| `index.html` | 화면 틀과 창 |
| `styles.css` | 디자인 |
| `ui.js` | 화면 그리기. `app.js`의 그리기 함수를 바꿔 씀 |
| `app.js` | 매칭 규칙과 기록. [기존 앱](https://github.com/ebc-lang/verticalbadminton)(커밋 `ae87723`)에서 가져와 저장 부분만 바꿈 |

파일을 고치면 `index.html`에서 그 파일의 `?v=` 숫자를 올려야 아이패드가 새 파일을 받습니다.
