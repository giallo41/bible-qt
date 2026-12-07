# bible-qt
Daily Bible reading and QT App

## 배포 구조

```
로컬 → git push (main) → GitHub Actions → FTP 업로드 → Cafe24 /www → https://bibleqt.org
```

- `public/` : 웹에 공개되는 파일 (Cafe24 `/www/` 로 업로드됨)
- `.github/workflows/deploy.yml` : `main` 브랜치에 push 될 때 자동 배포

## 최초 설정 (1회)

### 1. Cafe24 FTP 정보 확인
Cafe24 관리자 → **나의서비스관리 → 서비스 접속정보** 에서 확인
- FTP 호스트: `<FTP아이디>.cafe24.com`
- FTP 아이디 / 비밀번호
- 웹 루트 폴더: `/www`

### 2. GitHub Secrets 등록
GitHub 저장소 → **Settings → Secrets and variables → Actions → New repository secret**

| 이름 | 값 |
|---|---|
| `CAFE24_FTP_HOST` | `<FTP아이디>.cafe24.com` |
| `CAFE24_FTP_USER` | FTP 아이디 |
| `CAFE24_FTP_PASSWORD` | FTP 비밀번호 |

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
- 기존 `/www/index.php` 등 Cafe24 기본 파일이 있으면 `index.html` 보다 우선될 수 있으니 FTP로 접속해 삭제하세요.
- FTP-Deploy-Action 은 서버에 `.ftp-deploy-sync-state.json` 파일을 만들어 변경된 파일만 업로드합니다.
