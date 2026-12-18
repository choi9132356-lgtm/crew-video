# 크루다에라 가사 영상 주문

인스타그램으로 들어온 아티스트가 **16:9 풀버전 가사 영상**을 주문하는 페이지입니다. 기본 4,000원이고, 플레이어형과 타이포그래피형 중 하나를 고릅니다. 쇼츠/릴스용 1:1 정사각형을 더하면 2,000원이 붙습니다.

이 사이트는 주문만 받습니다. 영상을 만들거나 음원을 서버에 저장하지 않습니다. 음원과 커버는 주문자 브라우저에서 **구글 드라이브로 바로** 올라갑니다. Railway는 페이지와 짧은 API만 담당합니다.

영상 렌더는 이 저장소 밖의 비공개 작업입니다. 여기서는 폴더를 만들어 두고, 나중에 사람이 `주문접수` → `제작중` → `완성`으로 옮깁니다.

## 직접 하셔야 하는 일

배포가 끝나도 아래를 직접 해야 주문이 열립니다.

1. **주문 파일만 담을 구글 계정**을 하나 만듭니다. 개인 계정도 기술적으로는 되지만, 용량과 파일을 나누려면 전용 계정이 안전합니다.
2. 그 계정으로 구글 클라우드에서 Drive API를 켜고, OAuth 동의 화면을 **프로덕션**으로 게시합니다. 개인정보처리방침 URL은 `https://video.movieday.co.kr/privacy` 입니다. 테스트 상태로 두면 로그인 토큰이 7일 뒤에 죽습니다.
3. 컴퓨터에서 `npm run auth`를 한 번 실행해 **새로고침 토큰**을 받습니다. 이 값은 비밀번호입니다. 깃허브에 올리지 마세요.
4. Railway 프로젝트에 이 저장소를 연결하고, 아래 환경 변수를 넣습니다. 계좌 번호는 예시가 아니라 **실제 계좌**로 바꿉니다.
5. 배포 로그 또는 구글 드라이브에서 `CREW DA ERA 가사영상` 폴더를 확인하고, 그 폴더 ID를 `DRIVE_ROOT_FOLDER_ID`에 넣은 뒤 한 번 더 배포합니다.
6. Railway 사용자 도메인에 `video.movieday.co.kr` 을 연결합니다. 공개 주소는 `https://video.movieday.co.kr`, 개인정보처리방침은 `https://video.movieday.co.kr/privacy` 입니다.
7. 휴대폰으로 시험 주문을 넣고, 드라이브 `주문접수` 폴더에 음원, 커버, `lyrics.txt`, `order.json`이 생겼는지 확인합니다.
8. 시험 폴더는 드라이브에서 지웁니다. 지우면 오늘 자리가 다시 비고, 안 지우면 그날 3팀에 포함됩니다.
9. 인스타그램에 주소를 올립니다.

입금 확인과 폴더 이동은 이 사이트가 하지 않습니다. `주문접수`를 보고 입금이 확인되면 그 폴더를 `제작중`으로 옮기고, 영상이 끝나면 `완성`으로 옮기면 됩니다.

실제 작업을 시작할 때 `제작중`으로 옮기고 착수 시각을 기록합니다. 그 전에 접수된 취소 요청은 입금 여부를 확인해 결제금 전액을 계좌이체로 환불합니다. 고객은 [환불 정책](/public/refund.html)에 안내된 전화나 이메일로 신청하며, 운영자가 주문번호와 입금 내역을 확인해 처리합니다.

주문 시 이용약관, 환불 정책, 맞춤 제작물 청약철회 제한에 대한 동의를 각각 받고 `order.json`에 문서 버전과 동의 시각을 기록합니다. 동의 대상 문구가 바뀌면 `public/index.html`의 `policyVersion`, 정책 페이지의 문서 버전, 그리고 `src/validate.js`의 버전을 함께 갱신합니다.

## 돈이 오가는 방식

주문 직후 화면에 은행, 계좌, 예금주, 금액, 주문번호가 나옵니다. 안내 문구는 이렇게 고정입니다.

- 입금이 확인되면 작업을 시작합니다.
- 보통 약 2시간 안에 끝납니다.
- 입금자명은 아티스트명과 같게, 메모에는 주문번호를 적어 달라고 안내합니다.

계좌는 코드에 없습니다. Railway 환경 변수 `BANK_NAME`, `BANK_ACCOUNT`, `BANK_HOLDER`만 읽습니다.

## 드라이브에 쌓이는 모습

루트 폴더 이름은 `CREW DA ERA 가사영상` 입니다. 그 안에 폴더 세 개를 만들어 둡니다.

```
CREW DA ERA 가사영상/
  주문접수/
    20261204_블루필드_밤공기/
      my song.mp3      ← 올린 파일 이름 그대로
      cover.png
      lyrics.txt
      order.json
  제작중/
  완성/
```

폴더 이름의 날짜는 **한국시간(Asia/Seoul)** 입니다. 아티스트명과 제목에 슬래시처럼 폴더 이름에 쓰면 안 되는 문자가 있으면 공백으로 바꿉니다. 같은 이름이 이미 있으면 주문번호 끝을 붙입니다.

하루 최대 10건(설정으로 낮출 수 있음)입니다. `주문접수`, `제작중`, `완성` 바로 아래 및 각 단계의 `일반주문` 하위에 있는 **오늘 날짜로 시작하는 폴더**를 합쳐서 셉니다. 제작중으로 옮겨도 오늘 개수에 그대로 남습니다. 폴더를 지우면 그 자리는 다시 비워집니다. 데이터베이스는 없습니다.

파일을 올리다가 창을 닫거나 전송이 실패하면, 아직 접수 전인 폴더는 지워서 자리를 돌려줍니다. 접수가 끝난 주문은 이 페이지에서 지우지 않습니다.

### order.json

`lyrics.txt`는 가사만 있는 텍스트입니다. `order.json`은 주문 전체입니다. 예시는 아래와 같습니다.

```json
{
  "schemaVersion": 1,
  "orderId": "CDE-20261204-AB23CD",
  "status": "접수",
  "createdAt": "2026-12-04T21:05:11+09:00",
  "submittedAt": "2026-12-04T21:06:02+09:00",
  "timezone": "Asia/Seoul",
  "artistName": "블루필드",
  "songTitle": "밤공기",
  "email": "blue@example.com",
  "videoType": "full",
  "videoTypeLabel": "플레이어형 · 16:9 풀버전 + 1:1 정사각형",
  "video_type": "player",
  "addon_square": true,
  "price_base": 4000,
  "price_addon": 2000,
  "price_total": 6000,
  "lyrics": "가사 전문",
  "priceKrw": 6000,
  "currency": "KRW",
  "paymentMethod": "bank_transfer",
  "folderName": "20261204_블루필드_밤공기",
  "files": {
    "audio": { "name": "my song.mp3", "mimeType": "audio/mpeg", "size": 12345678, "driveFileId": "..." },
    "cover": { "name": "cover.png", "mimeType": "image/png", "size": 234567, "driveFileId": "..." },
    "lyrics": { "name": "lyrics.txt", "mimeType": "text/plain", "driveFileId": "..." }
  }
}
```

기본 영상은 16:9 풀버전입니다. `videoType`은 `full`로 둡니다. `video_type`은 `player`(플레이어형) 또는 `typography`(타이포그래피형)입니다. `addon_square`가 참이면 1:1 정사각형이 추가되고 `price_addon`이 붙습니다. `priceKrw`와 `price_total`은 서버가 계산한 합계입니다. 고객이 보낸 금액은 쓰지 않습니다. `status`는 파일을 올리는 동안 `업로드중`, 주문이 끝나면 `접수`입니다. 기본 가격은 `PRICE_KRW`(기본 4000), 추가 금액은 `ADDON_SQUARE_KRW`(기본 2000)입니다.

## 왜 서비스 계정이 아닌가

구글 서비스 계정은 **개인 드라이브 용량이 없고 파일을 소유할 수 없습니다.** 그 상태로 업로드하면 `storageQuotaExceeded`로 실패합니다. 2025년 4월 15일 이후에 만든 서비스 계정은 내 드라이브에 파일을 둘 수 없습니다.

그래서 기본 방식은 **사람 계정의 OAuth 새로고침 토큰**입니다. 파일은 그 계정의 드라이브 용량을 쓰고, 권한은 `drive.file`만 요청합니다. 이 권한은 이 앱이 만든 파일만 열고, 계정의 다른 문서는 보지 않습니다. 구글의 민감 권한 심사를 기다리지 않아도 됩니다. 대신 직접 만든 폴더 ID를 붙여 넣을 수는 없습니다. 앱이 만든 `CREW DA ERA 가사영상` 폴더만 씁니다.

워크스페이스 **공유 드라이브**가 있으면 서비스 계정도 됩니다. 공유 드라이브는 조직 용량을 쓰기 때문에 서비스 계정의 용량 문제가 없습니다. 그 경우에만 `GOOGLE_AUTH_MODE=service_account`를 쓰고, 서비스 계정을 공유 드라이브의 콘텐츠 관리자로 초대한 뒤 `DRIVE_SHARED_DRIVE_ID`와 그 안의 `DRIVE_ROOT_FOLDER_ID`를 넣습니다.

## 1. 구글 클라우드 설정

1. 주문용 구글 계정으로 [Google Cloud Console](https://console.cloud.google.com/)에 로그인합니다.
2. 상단 프로젝트 선택 → **새 프로젝트** → 이름 `crew-da-era-orders` → 만들기. 만든 프로젝트가 선택돼 있는지 확인합니다.
3. 검색창에 `Google Drive API`를 입력하고 들어가 **사용**을 누릅니다.
4. **API 및 서비스 → OAuth 동의 화면**.
   - 사용자 유형: **외부** → 만들기.
   - 앱 이름: `CREW DA ERA 가사영상`
   - 사용자 지원 이메일, 개발자 연락처: 그 구글 계정.
   - 애플리케이션 홈페이지: `https://video.movieday.co.kr`
   - 개인정보처리방침: `https://video.movieday.co.kr/privacy` (이 사이트 `/privacy`. 구글이 게시 전에 이 주소가 열리는지 확인합니다. 도메인 연결 뒤에 넣으세요.)
   - 저장 후 범위 단계에서 `Google Drive API`의 **`.../auth/drive.file`** (앱이 만들거나 연 파일만 보기)를 추가합니다. `drive` 전체 권한은 고르지 마세요. 심사가 필요합니다.
   - 테스트 사용자에 같은 구글 계정을 추가합니다.
   - **게시 상태를 프로덕션으로 바꿉니다.** `drive.file`은 민감 권한이 아니라서 심사 없이 게시할 수 있습니다. 테스트로 남겨 두면 토큰이 7일 뒤 만료됩니다.
5. **API 및 서비스 → 사용자 인증 정보 → 사용자 인증 정보 만들기 → OAuth 클라이언트 ID**.
   - 애플리케이션 유형: **데스크톱 앱**.
   - 이름: `lyric-order`.
   - 만들기 후 **클라이언트 ID**와 **클라이언트 보안 비밀번호**를 복사합니다.

## 2. 새로고침 토큰

컴퓨터에 [Node.js LTS](https://nodejs.org/)가 필요합니다. 이 폴더에서:

```bash
cp .env.example .env
```

`.env`에 방금 복사한 값만 넣습니다.

```bash
GOOGLE_AUTH_MODE=oauth
GOOGLE_CLIENT_ID=아까_복사한_아이디
GOOGLE_CLIENT_SECRET=아까_복사한_비밀번호
```

그 다음:

```bash
npm install
npm run auth
```

터미널에 긴 주소가 나옵니다. 브라우저에 붙여 넣고, **주문용 구글 계정**으로 허용합니다. 터미널에 `GOOGLE_REFRESH_TOKEN`으로 넣을 한 줄이 출력됩니다.

- 이 줄을 깃허브, 카카오톡, 이 저장소의 `.env` 커밋에 올리지 마세요. Railway 변수에만 넣습니다.
- 토큰이 안 나오면 [구글 계정 권한](https://myaccount.google.com/permissions)에서 이 앱을 지우고 `npm run auth`를 다시 실행합니다.

### 로컬 KG이니시스 카드 결제 테스트

포트원 콘솔에서 KG이니시스 **V2 테스트 연동** 채널을 만들고 다음 값을 로컬 `.env`에 설정합니다. 테스트 채널의 PG 상점 아이디는 콘솔에서 제공하는 `INIpayTest`를 사용합니다.

```dotenv
GOOGLE_AUTH_MODE=mock
PORTONE_TEST_STORE_ID=
PORTONE_TEST_CHANNEL_KEY=
PORTONE_TEST_API_SECRET=
```

`node --env-file=.env src/server.js`로 실행하고 [테스트 결제 화면](http://127.0.0.1:3000/test-payment)을 엽니다. 서버는 포트원에서 조회한 완료 건의 결제 ID, 상점, 테스트 채널, 카드 수단, 통화, 금액을 확인합니다. 테스트 화면은 운영 환경과 Railway에서 비활성화되며 주문이나 주문 알림을 만들지 않습니다. API Secret은 저장소에 커밋하지 않습니다.

같은 설정으로 [로컬 주문 화면](http://127.0.0.1:3000/)에서 테스트 파일을 첨부하고 계좌이체 또는 신용카드를 선택할 수 있습니다. 주문 흐름의 테스트 데이터는 로컬 mock 드라이브에 저장됩니다. 계좌이체 주문은 입금 대기(`awaiting_transfer`), 카드 주문은 결제 대기(`awaiting_card`)로 기록됩니다. 테스트 카드 주문은 서버의 승인 검증이 끝나면 `paid` 상태로 접수됩니다. 결제창을 닫거나 모바일에서 되돌아오면 같은 브라우저 탭에서 주문과 결제 ID를 이어서 확인할 수 있습니다. 카드 테스트를 활성화한 환경의 주문 알림에는 결제수단과 상태가 포함되며 카드 알림에는 `testPayment: true`가 포함됩니다. 운영의 계좌이체용 주문 알림은 기존 형식을 사용합니다.

## 3. Railway

1. [Railway](https://railway.app/)에서 **New Project → Deploy from GitHub repo**로 이 저장소를 고릅니다.
2. 이 저장소의 `Dockerfile`로 빌드됩니다. 시작 명령은 `node src/server.js`이고, 상태 확인 주소는 `/api/health`입니다. 따로 시작 명령을 덮어쓰지 않아도 됩니다.
3. 서비스 → **Variables**에 아래를 넣습니다.

| 변수 | 넣을 값 |
| --- | --- |
| `GOOGLE_AUTH_MODE` | `oauth` |
| `GOOGLE_CLIENT_ID` | 클라우드에서 복사한 클라이언트 ID |
| `GOOGLE_CLIENT_SECRET` | 클라이언트 보안 비밀번호 |
| `GOOGLE_REFRESH_TOKEN` | `npm run auth`가 출력한 토큰 |
| `DRIVE_ROOT_FOLDER_ID` | 첫 배포 때는 비워 둡니다. 폴더가 생긴 뒤 채웁니다. |
| `DAILY_ORDER_CAP` | `10` |
| `PRICE_KRW` | `4000` |
| `ADDON_SQUARE_KRW` | `2000` |
| `BANK_NAME` | 실제 은행 이름 |
| `BANK_ACCOUNT` | 실제 계좌 |
| `BANK_HOLDER` | 예금주 |
| `NODE_ENV` | `production` |

`GOOGLE_AUTH_MODE=mock`은 로컬 미리보기 전용입니다. Railway에 넣으면 주문이 거절됩니다. mock은 음원을 서버 디스크에 저장하기 때문입니다.

4. 배포가 끝나면 **Deploy Logs**에서 `드라이브 루트 폴더를 만들었습니다. DRIVE_ROOT_FOLDER_ID=...`를 찾습니다. 그 값을 변수로 저장하고 다시 배포합니다. 로그를 못 찾겠으면 드라이브에서 `CREW DA ERA 가사영상` 폴더를 열고, 주소의 `folders/` 뒤를 복사해도 됩니다.
5. **Settings → Networking → Generate Domain**으로 `*.up.railway.app` 주소를 만들어 먼저 열어 봅니다.

변수를 바꾼 뒤에는 새 배포가 끝날 때까지 기다립니다.

## 4. video.movieday.co.kr 연결

공개 주소는 `https://video.movieday.co.kr` 입니다. 개인정보처리방침은 `https://video.movieday.co.kr/privacy` 입니다.

1. Railway 서비스 → **Settings → Networking → Custom Domain**.
2. `video.movieday.co.kr` 을 입력합니다.
3. Railway가 보여주는 CNAME 대상(보통 `....up.railway.app`)을 복사합니다.
4. `movieday.co.kr` DNS에 CNAME을 추가합니다.
   - 호스트/이름: `video`
   - 값/대상: Railway가 보여준 주소
5. 몇 분에서 길면 한두 시간 뒤 자물쇠(인증서)가 켜지면 `https://video.movieday.co.kr` 과 `https://video.movieday.co.kr/privacy` 를 엽니다.
6. Cloudflare를 쓰면 주황 구름(프록시) 때문에 인증서가 멈출 수 있습니다. 처음에는 **DNS only(회색 구름)**로 두세요.
7. Railway 변수 `PUBLIC_BASE_URL` 에 `https://video.movieday.co.kr` 을 넣습니다. 끝에 `/`는 없습니다.

주소가 열린 뒤에 구글 OAuth 동의 화면의 개인정보처리방침 URL을 `https://video.movieday.co.kr/privacy` 로 저장하고 프로덕션으로 게시합니다.

## 5. 시험 주문

1. 휴대폰 브라우저로 주소를 엽니다. 인스타그램 안 브라우저도 파일 선택이 됩니다.
2. 짧은 mp3와 작은 사진으로 한 건 주문합니다. 반주만 있는 MR은 받지 않는다는 문구가 음원 칸에 있습니다.
3. 완료 화면의 계좌가 실제 계좌인지 확인합니다.
4. 드라이브 `주문접수/날짜_아티스트명_제목/`에 음원(원래 파일 이름), 커버, `lyrics.txt`, `order.json`이 있는지 확인합니다.
5. 시험 폴더를 삭제합니다.

페이지가 "지금은 주문을 받을 수 없어요"이면 Railway 로그의 드라이브 오류를 봅니다. 토큰, Drive API 사용 여부, 폴더 ID를 순서대로 확인하면 됩니다.

오늘 접수 한도가 차면 폼 대신 **마감**이 나오고, API도 새 주문을 거절합니다. 한국시간으로 날짜가 바뀌면 다시 열립니다. 한도를 낮추려면 `DAILY_ORDER_CAP`을 수정하고 다시 배포합니다.

## 로컬에서 미리 보기

구글 계정 없이 화면만 보려면:

```bash
cp .env.example .env
npm install
npm start
```

`.env`를 안 만들어도 개발 모드에서는 mock으로 뜹니다. 브라우저에서 `http://localhost:3000`을 엽니다. 화면 위 노란 안내처럼, 파일은 이 컴퓨터의 `data/mock-drive/`에만 저장됩니다. 구글 드라이브로 가지 않습니다.

테스트:

```bash
npm test
```

## 파일이 서버를 안 거치는 방식

큰 파일은 Railway를 통과하면 안 됩니다. 순서는 이렇습니다.

1. 브라우저가 주문 정보(이름, 가사, 파일 이름과 크기)만 이 서버에 보냅니다.
2. 서버가 구글에 **재개 가능 업로드 세션**을 열고, 세션 주소만 브라우저에 돌려줍니다. 구글 액세스 토큰은 브라우저에 주지 않습니다.
3. 브라우저가 그 주소로 음원과 커버를 **직접 PUT** 합니다. 8MB 단위라서 진행 막대가 움직이고, 한 조각이 실패하면 그 조각만 한 번 더 시도합니다.
4. 서버는 드라이브에 파일이 도착했는지 확인한 뒤, 작은 `lyrics.txt`와 `order.json`만 직접 씁니다. 이 둘은 수십 KB라서 Railway 사용량에 의미가 없습니다.

세션을 열 때 서버는 브라우저의 `Origin`(이 사이트의 주소)을 구글에 같이 보냅니다. 구글 업로드 서버는 그 Origin으로 CORS를 고정합니다. Origin 없이 연 세션은 브라우저 사전 요청에서 막혀서, 파일은 올라가지 않고 화면에는 전송 실패만 남습니다. 그래서 다른 사이트에서 이 API를 호출해도 세션을 열어 주지 않습니다.

확인한 내용:

- `https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable` 사전 요청은 요청한 Origin을 `access-control-allow-origin`으로 돌려주고, `PUT`과 `content-type`, `content-range`를 허용합니다. `npm run verify:cors`로 다시 볼 수 있습니다.
- 크롬에서 교차 출처 PUT은, 세션이 그 페이지 Origin을 허용할 때만 성공했습니다. Origin이 다르면 브라우저가 막았습니다.
- 크롬의 XHR은 이어서 올릴 때의 `308` 응답을 읽을 수 있어서, 조각을 나눠 올리는 진행 막대가 동작합니다.
- 없는 세션 주소에 대한 사전 요청은 CORS 헤더가 없습니다. 세션이 만들어진 뒤에야 Origin이 붙는 구글 업로드 서버의 동작과 같습니다.
- 이 개발 환경에는 구글 계정이 없어서, 실제 드라이브 폴더에 파일을 넣는 마지막 단계까지는 실행하지 못했습니다. 시험 주문 1건으로 그 단계를 확인해 주세요.

토큰을 브라우저에 주는 방식은 쓰지 않습니다. 그러면 큰 파일은 여전히 서버를 안 타지만, 그 토큰으로 주문 폴더 밖까지 건드릴 수 있는 시간이 생깁니다. 세션 주소는 그 파일 하나만 올릴 수 있습니다.

## 환경 변수

전체 목록은 `.env.example`에 있습니다. 비밀이 들어 있는 파일은 `.gitignore`에 있어서 커밋되지 않습니다.

| 변수 | 설명 |
| --- | --- |
| `GOOGLE_AUTH_MODE` | `oauth`(권장), `service_account`(공유 드라이브), `mock`(로컬만) |
| `GOOGLE_CLIENT_ID` | OAuth 클라이언트 ID |
| `GOOGLE_CLIENT_SECRET` | OAuth 클라이언트 비밀번호 |
| `GOOGLE_REFRESH_TOKEN` | `npm run auth` 출력 |
| `GOOGLE_SERVICE_ACCOUNT_JSON` | 서비스 계정 JSON 또는 그 base64. 공유 드라이브일 때만 |
| `DRIVE_SHARED_DRIVE_ID` | 공유 드라이브 ID. 서비스 계정일 때 필수 |
| `DRIVE_ROOT_FOLDER_ID` | 앱이 만든 루트 폴더 ID |
| `DAILY_ORDER_CAP` | 하루 접수 상한. 기본 10, 최대 10 |
| `PRICE_KRW` | 16:9 풀버전 기본 가격. 기본 4000 |
| `ADDON_SQUARE_KRW` | 1:1 정사각형 추가 금액. 기본 2000 |
| `BANK_NAME` | 은행 |
| `BANK_ACCOUNT` | 계좌 |
| `BANK_HOLDER` | 예금주 |
| `PUBLIC_BASE_URL` | `https://video.movieday.co.kr` |
| `ALLOWED_ORIGINS` | 추가로 허용할 주소. 쉼표로 구분 |
| `ORDER_RATE_LIMIT` | 같은 IP가 10분에 주문을 시작할 수 있는 횟수. 기본 8 |
| `ORDER_WEBHOOK_URL` | 접수 완료 알림 주소. 비우면 보내지 않음 |
| `ORDER_WEBHOOK_SECRET` | 알림 서명 비밀. 비우면 서명을 붙이지 않음 |
| `ORDER_SHEET_ID` | 주문 기록 구글 시트 ID. 비우면 기록하지 않음 |
| `PROMO_ORDER_KEY` | 무료 홍보 주문 키. 비우면 모든 주문은 일반주문 |
| `PORT` | Railway가 넣어 줍니다 |

접수가 처음 끝나면 `ORDER_WEBHOOK_URL`로 JSON을 보냅니다. 취소된 주문과, 이미 접수된 주문을 다시 확인하는 요청에는 보내지 않습니다. 알림은 약 5초 안에 끝나며, 실패해도 고객 화면은 성공으로 남습니다.

본문은 `orderId`, `artistName`, `songTitle`, `email`, `priceKrw`, `videoTypeLabel`, `folderName`, `folderId`, `createdAt`, `video_type`, `addon_square`, `price_base`, `price_addon`, `price_total` 입니다. `priceKrw`와 `price_total`은 같은 합계입니다. `Content-Type`은 `application/json`입니다. 비밀이 있으면 헤더는 `X-Order-Signature: t=<unix초>,v1=<hex>` 입니다. `v1`은 `HMAC-SHA256`으로 `${t}.${본문}`을 서명하고, 키는 `ORDER_WEBHOOK_SECRET`의 UTF-8 바이트입니다. Bearer 헤더는 쓰지 않습니다.

`ORDER_SHEET_ID`가 있으면 같은 시점(접수 완료)에 구글 시트 `주문` 탭 A~T열에 한 줄을 추가합니다. S열은 주문 구분이고 T열(`video_type`)에는 영상 유형 키가 기록됩니다. 기존 영상명 표시 열은 그대로 사용합니다. 드라이브와 같은 구글 로그인 토큰을 쓰고, 시트는 이 앱이 만든 것이어야 합니다. 시트 기록이 실패하거나 변수가 비어 있어도 고객 주문은 그대로 성공합니다.

이지페이 심사용 결제창은 포트원 V2 이지페이 국내 일반결제 테스트 채널을 만든 뒤 Railway에 `PORTONE_KICC_REVIEW_STORE_ID`와 `PORTONE_KICC_REVIEW_CHANNEL_KEY`를 넣고 `PORTONE_KICC_REVIEW_ENABLED=true`로 활성화합니다. 심사용 버튼은 선택한 상품의 판매가로 결제창만 열며 실제 주문 접수와 분리됩니다. 포트원에서 테스트 환경인지 확인한 채널 키를 사용하고 심사 확인이 끝나면 활성화 변수를 끕니다.

주문은 기본적으로 `orderCategory`가 `general`(일반주문)입니다. 공개 주문 화면에는 무료 주문을 고르는 칸이 없습니다. `PROMO_ORDER_KEY`를 정한 뒤 `https://video.movieday.co.kr/?promo=그값` 으로 열면 그 주문만 `free_promo`(크루다에라_무료)로 기록되고, 화면에 `크루다에라 무료 홍보 주문`이 보입니다. 키가 다르거나 변수가 비어 있으면 일반주문입니다. 가격과 결제 방식은 그대로입니다. 이 키는 로그에 남기지 마세요.

서비스 계정 JSON은 한 줄 base64가 넣기 쉽습니다.

```bash
base64 -w 0 service-account.json
```

## 주문 화면에서 거르는 것

- 아티스트명, 곡 제목, 가사, 이메일은 필수입니다.
- 음원은 mp3만, 최대 20MB입니다. 브라우저에서 파일 앞부분을 봐서 mp3가 아니면 막습니다. 보컬이 있는지는 파일만으로 알 수 없어서, 안내 문구로 분명히 적혀 있습니다.
- 커버는 jpg 또는 png, 최대 15MB입니다.
- 사람에게는 안 보이는 칸(허니팟)이 채워지면 주문을 만들지 않습니다.
- 같은 IP의 반복 주문은 10분에 기본 8회까지입니다. 하루 접수 한도와는 별개입니다.
