# Weekly Papers v1.1.2 개발 및 동작

## 구성

[Zotero 10.0](https://www.zotero.org/support/dev/zotero_10_for_developers)용 부트스트랩 플러그인입니다. [Zotero의 JavaScript API](https://www.zotero.org/support/dev/client_coding/javascript_api)를 사용합니다.

| 파일 | 역할 |
| --- | --- |
| [manifest.json](../plugin/manifest.json) | 플러그인 ID, 버전, 호환 범위 |
| [bootstrap.js](../plugin/bootstrap.js) | 설정, 시계, 실행 잠금, 네트워크, 도구 메뉴와 설정 패널 등록 |
| [defaults.json](../plugin/defaults.json) | 신규 프로필의 기본값과 주제 목록 |
| [core.js](../plugin/core.js) | 주간 회차 계산, 중복 판별, 주제별 집계와 후보 선정 |
| [discovery.js](../plugin/discovery.js) | arXiv 질의 생성, Atom 응답 처리, 선택적 추천 연동 |
| [library.js](../plugin/library.js) | Zotero 항목 조회, 프리프린트 등록 및 PDF 첨부 |
| [runner.js](../plugin/runner.js) | 미리보기, 등록 계획 저장, 중단된 작업 복구 |
| [pane.xhtml](../plugin/pane.xhtml), [pane.css](../plugin/pane.css), [pane.js](../plugin/pane.js) | 설정 화면과 실행 기록 |
| [weekly.test.js](../tests/weekly.test.js) | 네트워크 연결 없이 실행하는 회귀 테스트 |
| [package_guide.py](../scripts/package_guide.py), [guide.css](../scripts/guide.css) | 한국어 HTML 설명서 생성과 공유용 ZIP 조립 |
| [release.yml](../.github/workflows/release.yml) | 버전 태그 검사, 테스트, 빌드와 GitHub Releases 게시 |

## 빌드

설치된 플러그인에는 별도 런타임이 필요 없습니다. 소스에서 빌드하려면 Make, zip, unzip, sed를 사용합니다. 자동 테스트는 Node.js 20 이상에서 실행합니다.

```sh
make test
make build
```

`make check`는 테스트와 XPI 빌드를 실행합니다. Makefile에 열거한 플러그인 파일만 압축하며 최상위에 `manifest.json`과 `bootstrap.js`가 위치합니다. 설치에 필요한 `update_url`은 수동 배포용 예약 도메인 `.invalid`로 설정했습니다.

공유용 ZIP까지 로컬에서 확인하려면 Python 3.10 이상과 Markdown 변환기를 준비합니다. 아래 예시는 Linux와 macOS용입니다.

```sh
python3 -m venv .venv
.venv/bin/python -m pip install -r scripts/requirements.txt
make package PYTHON=.venv/bin/python
```

`make package`는 테스트와 XPI 빌드 후 [사용 설명서](USER_GUIDE.md)의 설치 파일명과 목차 링크를 검사합니다. Markdown 원본, 오프라인 HTML, 화면 예시와 방금 만든 XPI를 한 폴더에 담아 압축합니다. `dist/`는 Git에서 제외되며 이전 버전의 파일은 새 ZIP에 들어가지 않습니다.

## GitHub Releases로 배포하기

1. [manifest.json](../plugin/manifest.json)의 `version`을 정하고 기존 플러그인 ID를 유지합니다. 태그에만 `v`를 붙입니다. 예를 들어 버전이 `1.1.2`이면 태그는 `v1.1.2`입니다.
2. README와 사용 설명서의 버전, 설치 파일명, 변경된 화면을 갱신합니다. 아래 [배포 전 확인](#배포-전-확인)을 마치고 소스, 문서, 빌드 스크립트와 워크플로를 함께 커밋합니다. 기존에 추적하던 `dist/` 파일을 제거하는 변경도 첫 전환 커밋에 포함합니다.
3. 배포할 커밋에서 다음 명령을 실행합니다. 이미 사용한 태그는 그대로 두고 다음 배포에는 새 버전을 사용합니다.

```sh
git push origin main
git tag -a v1.1.2 -m "Weekly Papers v1.1.2"
git push origin tag v1.1.2
```

4. GitHub의 **Actions → Release Weekly Papers**에서 `build`와 `publish` 결과를 확인합니다. [Releases](https://github.com/jungejblue/Zotero-Automation/releases)의 **Assets**에 `weekly-papers-1.1.2.xpi`와 `weekly-papers-1.1.2-ko.zip`이 모두 있는지 확인합니다.

일반 브랜치 푸시로는 배포가 시작되지 않습니다. [태그 필터](https://docs.github.com/en/actions/reference/workflows-and-actions/workflow-syntax#onpushbranchestagsbranches-ignoretags-ignore)에 맞는 태그를 푸시하면 워크플로가 태그와 플러그인 버전을 대조합니다. 일치하지 않거나 테스트·패키징이 실패하면 게시 단계가 실행되지 않습니다.

빌드 작업에는 저장소 읽기 권한만 부여합니다. 게시 작업은 [GitHub Actions의 기본 토큰](https://docs.github.com/en/actions/tutorials/authenticate-with-github_token)에 `contents: write` 권한을 부여해 [gh release create](https://cli.github.com/manual/gh_release_create)로 기존 태그에 릴리스를 만듭니다. 별도 개인 토큰과 Zotero API 키는 필요 없습니다. 비공개 저장소에서 배포하면 저장소를 읽을 수 있는 사용자가 릴리스에 접근할 수 있습니다.

## 주제 편집과 기록 호환성

설정 창은 저장된 설정의 복사본을 편집합니다. 체크박스는 검색 여부를 바꾸고 **편집**은 해당 주제의 입력란을 엽니다. **설정 저장**을 누르면 이름 중복, 선택된 주제와 검색 표현을 검사하고 프로필에 반영합니다. **변경 취소**는 저장된 설정을 복원합니다.

새 주제는 이름과 독립적인 `topic_` 접두사와 UUID로 식별합니다. 이름 변경 시 ID를 유지해 Inbox에서 분류를 기다리는 기존 논문을 계속 셉니다. 삭제 후 같은 이름으로 다시 만들면 새 ID를 부여합니다. 기존 항목, 컬렉션과 확정한 회차는 수정하지 않습니다.

v1.1.0부터 회차별 `topicNames`에 선정 당시의 주제 이름을 기록합니다. 이전 형식의 회차에는 당시의 기본 주제명, 현재 주제명, ID 순으로 표시할 값을 찾습니다. 설정을 저장하면 미리보기 캐시는 비우며, 이미 확정한 회차의 재시도는 원래 선정 목록을 사용합니다.

v1.1.1의 기본 주제 14개는 `01_Topics`의 각 하위 컬렉션과 하나씩 연결됩니다. 시작할 때 v1.1.0의 기본 주제 배열을 직렬화한 값과 저장된 배열의 체크섬을 비교합니다. 일치할 때만 주제 배열을 교체하며, 일정과 등록 위치, 공통 조건 및 예약 기준 시각은 유지합니다. 직접 편집한 목록에는 **기본 주제 불러오기 → 설정 저장**으로 적용할 수 있습니다.

기본 목록에서 `localization`은 ID를 유지하고 매핑 관련 표현을 추가했습니다. `vlm`과 `vla`는 `vlm_vla`로 통합했습니다. 새 목록으로 분류 대기 항목을 셀 때 이전의 두 ID가 같은 논문에 있으면 한 편으로 집계합니다. 사용자가 두 주제를 분리해 둔 설정과 과거 회차의 원본은 유지됩니다.

## 검색과 선정

v1.1.2에서는 14개 기본 주제에 같은 12개 분야 코드를 적용합니다. 각 주제의 검색식에서 분야 코드는 `OR`로 묶습니다. 분야 수가 늘어나도 주제마다 페이지당 한 번씩 요청합니다.

[arXiv API](https://info.arxiv.org/help/api/user-manual.html)에 주제별로 요청합니다. 분야 코드 중 하나를 만족하고 제목 또는 초록에 공통 응용 분야와 주제별 검색 표현이 각각 하나 이상 들어간 논문이 대상입니다. 로컬 비교에서는 대소문자와 구두점 차이를 무시합니다. 공통 제외어는 모든 주제에, 개별 제외어는 해당 주제에 적용합니다.

한 페이지는 100건입니다. 기본 상한은 주제당 3페이지이며 상한에 걸리면 결과에 표시합니다. [arXiv 요청 간격 정책](https://info.arxiv.org/help/api/tou.html)에 따라 요청은 직렬화하고 시작 시각을 최소 3.1초 간격으로 둡니다. 기준 논문이 있으면 추천 결과에서도 arXiv ID를 확인하고 같은 기간과 로컬 검색 조건을 적용합니다. 추천 요청 실패는 경고로 남깁니다.

1. 개인 라이브러리 전체에서 휴지통을 포함한 기존 논문을 확인합니다. DOI, 버전을 제외한 arXiv ID, 정규화한 제목을 대조합니다. 제목이 36자 이상이고 저자 성이 겹치면 편집 거리도 검사합니다. 표현이 크게 바뀐 출판본은 공통 식별자가 없을 때 놓칠 수 있습니다.
2. 제목에 방법론이 있으면 3점, 응용 분야가 있으면 2점을 더합니다. 제목과 초록에 나타난 서로 다른 방법론 표현은 하나에 1점씩 최대 3점을 더합니다.
3. 집계 컬렉션에서 프리프린트, 학술지·학회 논문, 보고서, 학위 논문, 원고를 셉니다. 한 주제 안에서는 같은 항목을 한 번만 셉니다. 여러 주제가 공유하는 컬렉션은 제목과 초록의 표현으로 구분하고, 구분이 어려우면 수집 이력을 참조합니다.
4. 아직 주제별로 분류되지 않은 자동 등록 항목은 Inbox에 남아 있는 동안 수집 당시의 주제로 셉니다. 수동 분류가 이루어지면 현재 소속을 우선합니다.
5. 적합한 후보가 있는 주제 중 보유량이 적은 주제부터 선정합니다. 동률일 때는 관련성, 제출일, arXiv ID 순으로 비교합니다. 한 편을 선택할 때마다 모든 해당 주제의 예상 수량을 갱신합니다. 여러 주제에 해당해도 등록은 한 번입니다.

## 실행과 복구

- 자동 실행 기준은 한국 표준시(UTC+9)입니다. Zotero UI가 준비된 후 10초 뒤 처음 확인하고, 이후 30초마다 확인합니다. 예약을 새로 켜거나 시각을 바꾸면 변경 시점 이후의 첫 예약부터 적용합니다.
- 프로필 환경설정 `extensions.zotero.weeklyPapers.settings`에 설정을 저장합니다. 새 버전의 기본값을 적용하려면 화면에서 **기본값 불러오기**를 누른 다음 저장합니다.
- v1.1.2부터 환경설정에 `version: 1`을 기록합니다. 버전 정보가 없는 기존 설정에서는 `categories`가 이전 기본 배열과 순서까지 일치할 때만 12개 분야로 확장합니다. 주제 목록은 별도로 비교하며 예약 기준 시각 `since`는 유지합니다. 새 설정을 저장한 뒤에는 시작할 때 이 변환을 반복하지 않습니다.
- `weekly-papers.json`은 Zotero 프로필 폴더에 있습니다. 선정 결과, 주제, 항목 키, 단계, 오류를 보관합니다. 현재 데이터 폴더와 기록의 경로가 다르면 등록을 중단합니다. 프로필 폴더를 다른 사용자에게 전달하지 마세요.
- 첫 저장 전에 선정한 논문과 생성할 키를 임시 파일을 거쳐 기록합니다. 저장 직후 종료되어도 같은 키에 일치하는 논문이 있으면 재사용합니다. 사용자 삭제나 변경으로 식별이 달라진 기존 항목은 건너뜁니다.
- 원문은 `Zotero.Attachments.importFromURL`로 첨부합니다. 해당 논문에 PDF가 이미 있으면 추가하지 않습니다. 처리 완료 후 등록 이력에서 초록과 저자 목록을 제거합니다.
- 검색 실패 시 자동 확인은 30분 뒤에 재개합니다. 목록이 확정된 회차의 부분 실패는 시도 횟수가 3회 미만이고 30분이 경과하면 자동으로 재시도합니다. 미완료 회차는 설정 창에서 수동으로 재시도할 수도 있습니다.

## 배포 전 확인

기존 기본 목록은 새 주제로 바뀌고 사용자 편집 목록과 일정은 업데이트 후 유지되는지 확인합니다. 새 주제를 추가하고 다른 주제를 편집한 뒤 저장과 재시작을 시험합니다. 이름 중복, 빈 검색 표현, 마지막 주제 삭제, 삭제 취소, 과거 회차의 이름 표시도 확인합니다.

깨끗한 Zotero 테스트 프로필에서 XPI를 설치하고, 테스트용 등록 컬렉션을 준비합니다. 도구 메뉴가 열리는지, 서울 시간 예약이 맞는지, 미리보기에서 항목이 생기지 않는지 확인합니다. 등록 후에는 태그, PDF 부모 관계, 같은 주 재실행, 재시도, 앱 재시작 후의 기록을 확인합니다. 실제 검색 서버의 응답 상태와 Zotero 파일 동기화는 별도로 확인합니다.
