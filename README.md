# bible-qt
Daily Bible reading and QT App

## 기능
- 달력에서 날짜를 골라 그날의 말씀 본문과 QT 해설 읽기 (로그인 없이 가능). 오늘 이후 날짜는 그날 00:00 (KST)에 공개됨 (관리자는 미리 등록·확인 가능)
- 로그인 후 날짜별 묵상/감사 노트 작성·수정·삭제
- 노트를 쓰면 그날이 자동으로 QT 완료 체크, 수동 체크/해제도 가능
- 이번 달 완료 일수, 연속 일수 표시
- 관리자는 날짜별 말씀·해설·묵상 질문(최대 2개) 등록/편집 (**가장 먼저 가입한 계정이 관리자**)
  - 해설은 마크다운 지원: `# 큰 제목`, `## 소제목`, `### 작은 제목`, `**굵게**`, `*기울임*`, `==형광펜==`, `~~취소선~~`, `- 목록`, `1. 번호`, `> 인용`, `---`, `[링크](https://…)` (편집기 도구 막대·미리보기)
  - 해설에 이미지: [이미지] 버튼·붙여넣기·끌어다 놓기로 올리거나(`![설명](주소)`), https 이미지 주소(.jpg/.png/.gif/.webp 등)를 한 줄에 붙여 넣으면 이미지로 표시. 올린 이미지는 `public/uploads/YYYY/MM/` 에 저장(JPG·PNG·WebP는 회전 보정·위치정보 제거·긴 변 1600px로 축소, GIF는 그대로, 15MB 이하). `uploads/` 안에서는 스크립트가 실행되지 않음
  - 편집 중 저장하지 않은 내용은 이 브라우저에 날짜별로 임시 저장되어, 창을 닫거나 새로고침해도 다시 열면 이어서 작성
- 말씀에 유튜브 링크 첨부 → "말씀 듣기" (누르면 재생, youtube-nocookie)
- 본문이 4절을 넘으면 접고 "더보기"로 펼치기, 해설은 약 5줄 미리보기 후 "더보기"
- 묵상/감사를 "나만 보기" 또는 "공유"로 저장 → 날짜별 "함께 나누는 묵상·감사"에 표시 (관리자는 공유 해제 가능)
- 공유된 묵상·감사에 하트(좋아요) 누르기 · 취소 (로그인 필요, 내 글에는 받은 하트 수 표시)
- 구절을 눌러 하이라이트 → "내 기록 > 하이라이트"에 모아 보기, 엑셀(.xlsx)·워드(.docx)로 내려받기
- 내 기록(`#me`): 완료일·연속일·묵상/감사 수 통계, 월별 차트, 작성 이력, 묵상·감사 기록 엑셀(.xlsx)·워드(.docx) 내려받기
- Awards(`#me/awards`): 3·7·30·90·365일 연속 배지(반복 달성 횟수 포함), 월 개근·연 개근 배지
- 관리(`#admin`): 가입자·활동 사용자·좋아요 통계, 일별 차트, 좋아요를 많이 받은 나눔, 사용자별 활동표(받은·누른 좋아요 포함, 비공개 기록 내용은 노출 안 함)
- 내 계정 (상단 이름/사람 아이콘): 이름 변경, 로그인 이메일 변경(비밀번호 확인), 비밀번호 변경 (변경 시 다른 기기는 로그아웃)
- 비밀번호 찾기 (로그인 창 "비밀번호를 잊으셨나요?"): 가입 이메일로 임시 비밀번호(1시간 유효)를 `admin@bibleqt.org` 에서 발송. 임시 비밀번호로 로그인하면 바로 새 비밀번호로 바꾸도록 안내. 요청만으로는 기존 비밀번호가 바뀌지 않음 (주소당 2분에 1통·하루 5통, IP당 시간당 10회 제한, 가입 여부는 알려주지 않음)
  - 메일은 서버의 `mail()`(Cafe24 qmail)로 보내며, bibleqt.org SPF 레코드가 서버 IP를 허용. 스테이징(`/_stage/`)은 `data/mail-outbox-_stage.log` 에 기록하고 `@bibleqt.org` 주소에만 실제 발송
- 관리 > 회원 관리(`#admin/members`): 회원 이름·이메일 변경, 임시 비밀번호 발급(로그인 후 변경 요구), 관리자 지정/해제, 계정 삭제(이메일 확인). 여기서 발급한 임시 비밀번호는 관리자가 직접 전달
- 관리 > 접속 통계(`#admin/visits`): 일별 방문자·로그인 회원 접속, 시간대·기기별 방문, 비로그인 방문자 국가별 통계 (브라우저별 익명 ID, IP는 국가만 조회하고 미저장, 봇 제외, 30분 1회)
  - 국가 조회 표: `public/api/lib/geoip/ipv4.bin` (DB-IP Lite, CC BY 4.0). 한 달에 한 번쯤 `python3 tools/build_geoip.py` 로 갱신 후 커밋
- 관리 > YouTube(`#admin/youtube`): 말씀별 재생/YouTube 열기 클릭 수, 일별 클릭
- PC / 태블릿 / 스마트폰 반응형, 다크 모드 지원

## 구조
```
public/                 → 서버 ~/www 로 배포
  index.html            화면 (SPA, 빌드 없음)
  assets/app.js, app.css
  api/index.php         JSON API (PHP 8)
  api/lib/              API 내부 코드 (웹 접근 차단)
서버 ~/data/            배포와 무관하게 유지되는 데이터
  bibleqt.sqlite        DB (SQLite, 최초 요청 시 자동 생성)
  sessions/             로그인 세션
```
DB 백업: `scp cafe24:data/bibleqt.sqlite ./backup.sqlite`

## 배포 구조

```
로컬 → git push (main) → GitHub Actions → SSH(scp) 업로드 → Cafe24 /www → https://bibleqt.org
```

- `public/` : 웹에 공개되는 파일 (Cafe24 `/www/` 로 업로드됨)
- `.github/workflows/deploy.yml` : `main` 브랜치에 push 될 때 자동 배포

## 최초 설정 (1회)

### 1. Cafe24 SSH 정보 확인
Cafe24 관리자 → 호스팅 관리에서 SSH 접속 호스트·아이디·포트를 확인하고 SSH 키(개인키)를 발급받습니다.

### 2. GitHub Secrets 등록
GitHub 저장소 → **Settings → Secrets and variables → Actions → New repository secret**

| 이름 | 값 |
|---|---|
| `CAFE24_SSH_HOST` | SSH 호스트 (예: `bibleqt.org` 또는 `<아이디>.cafe24.com`) |
| `CAFE24_SSH_USER` | 호스팅(SSH) 아이디 |
| `CAFE24_SSH_PORT` | SSH 포트 (생략 시 22) |
| `CAFE24_SSH_KEY` | 개인키 파일 전체 내용 (`-----BEGIN ... KEY-----` ~ `-----END ... KEY-----`) |

### 3. 도메인 연결 (bibleqt.org)
- 도메인을 Cafe24에서 구매한 경우: **나의서비스관리 → 도메인 연결관리** 에서 bibleqt.org 를 호스팅에 연결
- 다른 업체에서 구매한 경우: 네임서버를 Cafe24 네임서버(`ns1.cafe24.com`, `ns2.cafe24.com`)로 변경 후 위 메뉴에서 연결
- (선택) **SSL 보안서버** 신청 시 https 사용 가능

### 4. 배포
```bash
git push origin main
```
GitHub 저장소 **Actions** 탭에서 진행상황 확인. 수동 실행은 *Run workflow* 버튼.

## 참고
- 기존 `/www/index.php` 등 Cafe24 기본 파일이 있으면 `index.html` 보다 우선될 수 있으니 SSH로 접속해 삭제하세요.
- scp 는 파일을 덮어쓰기만 하므로, `public/` 에서 지운 파일은 서버에서 직접 삭제해야 합니다.
