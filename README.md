# bible-qt
Daily Bible reading and QT App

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
