# Weekly Papers

Zotero 10에서 **발표 연도 제한 없이** 관심 주제의 arXiv 논문을 찾아 개인 라이브러리에 등록하는 플러그인입니다. Zotero 안에서 검색 조건, 수집 일정, 등록 편수를 관리합니다. **Zotero API 키나 별도 서버가 필요하지 않습니다.**

**v1.2.0부터 수동 등록은 횟수 제한이 없습니다.** 미리보기에서 개별 논문이나 원하는 여러 편을 골라 등록할 수 있습니다. **자동 실행**을 켜면 수동 등록과 별도로 매주 한 번 수집합니다.

[최신 GitHub Release](https://github.com/jungejblue/Zotero-Automation/releases/latest) · [화면을 보며 따라 하는 사용 설명서](docs/USER_GUIDE.md) · [빌드와 배포 방법](docs/development.md)

## 설치와 첫 실행

1. [GitHub Releases](https://github.com/jungejblue/Zotero-Automation/releases)의 **Assets**에서 `weekly-papers-1.2.0.xpi`를 받습니다. 사용 설명서와 화면 예시가 필요하면 `weekly-papers-1.2.0-ko.zip`을 받아 한 번만 풉니다. 그 안의 XPI는 그대로 둡니다.
2. Zotero에서 **도구 → 플러그인**을 엽니다. 톱니바퀴 메뉴의 **Install Plugin From File…**에서 XPI 파일을 선택하고 설치합니다.
3. 내 라이브러리 최상위에 `00_Inbox` 컬렉션이 있는지 확인합니다. 다른 컬렉션에 저장하려면 **도구 → Weekly Papers…**에서 등록 컬렉션을 바꾸고 아래의 **설정 저장**을 누릅니다.
4. **미리보기**로 후보를 확인한 후 원하는 논문 옆의 **개별 등록**을 누르세요. 여러 편을 한꺼번에 받으려면 원하는 항목만 체크하고 상단의 **등록**을 누릅니다.

미리보기와 등록이 진행되는 동안 설정 창을 닫아도 Zotero가 실행 중이면 작업은 계속됩니다. 다시 열면 진행 상태와 결과를 볼 수 있습니다.

![Zotero 10의 Weekly Papers 설정 화면](docs/settings.png)

## 수동 등록

| 원하는 작업 | 사용 방법 |
| --- | --- |
| 새 논문을 바로 등록 | 미리보기가 닫힌 상태에서 **등록**을 누르면 새로 검색해 회당 최대 편수까지 저장합니다. |
| 한 편만 등록 | **미리보기 → 개별 등록**을 누릅니다. 다른 논문의 체크 상태와 관계없이 해당 한 편만 처리합니다. |
| 여러 편 선택 | 처음에는 전체가 체크됩니다. **전체 선택**을 해제하고 원하는 항목을 체크한 뒤 상단의 **등록**을 누릅니다. |
| 남은 논문 확인 | 일부만 등록하면 남은 항목이 화면에 유지됩니다. **미리보기**를 다시 누르면 새로 검색합니다. |

![미리보기에서 세 편 중 두 편을 선택한 화면](docs/guide/preview.png)

등록 직전에 중복을 확인합니다. 이미 등록된 논문은 건너뛰며 선택하지 않은 논문으로 채우지 않습니다. 체크 해제는 현재 미리보기에만 적용되므로 이후 자동 검색이나 새 미리보기에 다시 나올 수 있습니다.

## 기본 동작

| 설정 | 기본값 |
| --- | --- |
| 자동 실행 | 매주 월요일 오전 6시, 한국 시간 |
| 수집량 | 수동·자동 모두 회당 최대 5편. 적합한 후보가 적으면 해당 편수만 등록 |
| 저장 위치 | 내 라이브러리의 `00_Inbox` |
| 항목 | 프리프린트, `To Read` 태그, arXiv 링크, 원문 PDF |
| 미리보기·수동 등록·자동 검색 | 전 기간, 주제당 기본 3페이지, 페이지당 최대 100편 |
| arXiv 검색 분야 | cs.CV, cs.RO, cs.AI, cs.LG, eess.SY, eess.IV, eess.SP, cs.CL, cs.MA, cs.GR, stat.ML, cs.NE |

이전 버전의 기본 분야 코드 4개를 그대로 사용했다면 업데이트 시 12개로 확장됩니다. 직접 편집한 목록은 유지됩니다. **공통 검색 조건 → arXiv 분야 코드**에서 목록을 바꾸고 **설정 저장**을 누르면 선택한 모든 주제에 적용됩니다.

설치 후 첫 예약 시각부터 자동 수집이 시작됩니다. Zotero가 닫혀 있거나 PC가 꺼져 있었다면 다음 시작 시 가장 최근에 놓친 회차를 처리합니다. 여러 주를 놓쳐도 한 회차 분량만 추가합니다. 수집을 일시 중지하려면 **자동 실행**을 해제한 뒤 **설정 저장**을 누릅니다.

한국 시간 월요일부터 일요일까지 자동 실행은 한 번입니다. 놓친 회차를 처리했거나 자동 검색 결과가 0편인 경우에도 해당 주의 자동 실행으로 셉니다. 수동 등록은 자동 실행 일정에 영향을 주지 않습니다. 자동 실행을 꺼도 수동으로 등록할 수 있습니다.

v1.1.2까지의 기록에는 등록 방식 구분이 없습니다. 업데이트한 주에 이전 버전의 등록 기록이 있으면 그 주의 자동 실행을 이미 처리한 것으로 봅니다. 수동 등록은 즉시 사용할 수 있습니다.

## 관심 주제

**도구 → Weekly Papers… → 관심 주제**에서 원하는 작업을 한 뒤 **설정 저장**을 누릅니다. 저장 전에는 **변경 취소**로 마지막 저장 상태를 불러올 수 있습니다.

| 작업 | 방법 |
| --- | --- |
| 추가 | **＋ 주제 추가**를 누르고 이름과 검색 표현을 입력합니다. 새 주제는 자동으로 체크됩니다. |
| 수정 | 주제 옆 **편집**에서 이름, 검색 표현, 제외어, 집계 경로, 추천 기준을 바꿉니다. |
| 잠시 제외 | 체크를 해제합니다. 검색 조건을 유지한 채 나중에 다시 켤 수 있습니다. |
| 삭제 | **편집 → 주제 삭제 → 삭제 확인**을 누릅니다. 등록된 논문, 컬렉션과 지난 주간 기록은 유지됩니다. |

선택한 주제는 한 개 이상이어야 합니다. **공통 검색 조건**의 기본 응용 분야는 자율주행입니다. 다른 분야를 추가한다면 응용 분야와 arXiv 분야 코드도 확인하세요. [새 주제 추가 예시](docs/USER_GUIDE.md#5단계-관심-주제와-검색어-바꾸기)

BEV 기반 인지 연구를 찾을 때는 **Perception**과 **Transformer**를 선택하세요. 공통 응용 분야에는 자율주행 표현 외에도 `BEVFormer`, `multi-camera images`, `3D object detection`, `nuScenes` 등을 포함합니다. 관심 주제의 검색 표현도 제목이나 초록에 하나 이상 있어야 합니다.

| 관심 주제 | 집계 컬렉션 (`01_Topics` 아래) | 검색 표현 예시 |
| --- | --- | --- |
| End-to-End Driving | `00_End-to-End Driving` | end-to-end, closed-loop driving |
| Perception | `01_Perception` | 3D object detection, semantic occupancy |
| Sensor Fusion | `02_Sensor Fusion` | sensor fusion, camera LiDAR fusion |
| Localization & Mapping | `03_Localization & Mapping` | SLAM, HD map construction |
| Prediction | `04_Prediction` | trajectory prediction, motion forecasting |
| Planning | `05_Planning` | motion planning, trajectory optimization |
| Control | `06_Control` | model predictive control, path tracking |
| Imitation Learning | `07_Imitation Learning` | behavior cloning, DAgger |
| Transformer | `08_Transformer` | transformer, deformable attention |
| World Model | `09_World Model` | world model, driving video generation |
| VLM & VLA | `10_VLM & VLA` | vision-language model, vision-language-action |
| Deep Learning | `11_Deep Learning` | deep learning, self-supervised learning |
| Dataset & Benchmark | `12_Dataset & Benchmark` | driving dataset, benchmark suite |
| Simulation | `13_Simulation` | driving scenario generation, CARLA |

v1.1.0의 기본 주제 10개를 그대로 사용했다면 업데이트할 때 새 목록을 적용합니다. 직접 편집한 목록은 보존합니다. 새 목록으로 교체하려면 **관심 주제 → 기본 주제 불러오기 → 설정 저장**을 누르세요. 이때 개인 주제와 주제별 설정은 교체되고 일정, 등록 위치, 주제 상위 컬렉션, 공통 검색 조건은 유지됩니다.

주제별 컬렉션은 보유량 집계에 사용합니다. 새 논문은 등록 컬렉션에만 넣습니다. 기존 컬렉션을 사용하려면 상위 컬렉션과 상대 경로를 맞추세요. 예를 들어 상위 컬렉션이 `Research`이고 그 아래 `Driving/Control`이 있다면 하위 컬렉션에 `Driving/Control`을 입력합니다. 집계 컬렉션을 비워 두면 수집 이력 중 아직 분류 전인 항목만 셉니다.

## 검색 범위와 순위

arXiv 관련도순으로 후보를 가져옵니다. 조회 상한을 넘고 주제별 페이지 수가 2 이상이면 마지막 한 페이지는 최신순으로 가져옵니다. 기본 3페이지에서는 관련도순 최대 200편과 최신순 최대 100편을 합칩니다. 같은 논문이 겹칠 수 있으며, 모든 검색 결과를 내려받지는 않습니다.

Zotero 개인 라이브러리 전체에서 휴지통을 포함해 중복을 검사합니다. 완전히 삭제한 논문은 과거 등록 이력만으로 제외하지 않습니다. 중단된 등록 작업에서 아직 처리 중인 논문은 중복 등록을 방지하기 위해 보류합니다.

보유량이 적은 주제를 먼저 채우고, 보유량이 같은 주제의 후보는 **관련성 45점, 최신성 20점, 인용 수 20점, 학회 등급 15점**을 합산해 비교합니다. 오래된 논문도 선정될 수 있습니다. 인용 수나 학회 정보가 없어도 후보에 남습니다. [계산 방식과 학회 등급 적용 범위](docs/development.md#선정-점수)

## 결과와 재시도

- 논문 제목을 클릭하면 arXiv 원문 페이지가 열립니다. **주제별 보유량과 선정 편수**에서 집계 결과를 볼 수 있습니다.
- 기록 목록에서 날짜·시각과 **수동 N회차** 또는 **자동** 표시를 확인하세요. **미완료**로 표시된 회차를 선택하고 **미완료 재시도**를 누르면 해당 회차에서 끝나지 않은 항목만 처리합니다.
- **등록 경로 확인** 오류가 나면 설정한 컬렉션이 내 라이브러리에 정확히 하나 있는지 확인하세요. 주제 집계 경로 경고는 해당 주제의 기존 보유량이 부정확할 수 있다는 뜻입니다.
- 네트워크가 끊기면 검색을 마친 것처럼 0편을 확정하지 않습니다. 연결이 복구된 뒤 다시 실행할 수 있습니다.

## 배포와 데이터

새 버전은 [Releases](https://github.com/jungejblue/Zotero-Automation/releases)에서 XPI를 받아 같은 방법으로 설치합니다. 기존 설정과 이력은 각 Zotero 프로필에 남습니다. 비공개 저장소에 접근할 수 없는 연구실원에게는 공유용 ZIP을 전달하세요. 자동 실행 여부와 등록 이력은 프로필별로 관리하므로 동일 라이브러리를 여러 PC에서 쓰면 한 PC에서만 자동 실행을 켜는 것을 권장합니다.

기본 검색에서는 arXiv에 분야 코드와 검색 표현을 보내고, 검색된 논문의 공개 arXiv ID를 [Semantic Scholar](https://api.semanticscholar.org/api-docs/graph)에 보내 인용 수와 발표처를 확인합니다. 기준 논문을 설정하면 [추천 서비스](https://api.semanticscholar.org/api-docs/recommendations)에도 사용자가 입력한 기준·제외 논문 ID를 보냅니다. Zotero의 기존 논문 목록은 로컬에서 비교합니다. 등록한 항목과 첨부의 동기화에는 Zotero 자체 설정이 적용됩니다.

배포자는 [개발 및 동작 문서](docs/development.md#github-releases로-배포하기)를 참고하세요. `dist/`는 로컬 빌드 폴더입니다. 버전 태그를 푸시하면 GitHub Actions가 테스트를 실행하고 XPI와 한국어 ZIP을 GitHub Release에 첨부합니다.
