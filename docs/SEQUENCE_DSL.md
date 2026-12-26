# 수열 전용 언어 설계 (DSL) v0.1.0
목표: 임의 코드 실행 없이 일반항·점화식·조건·정수 성질·자릿수 연산을 표현하고, 23항 정확 비교 및 일관된 비용 계산. 아래 문법·수치 한계는 v0.1 구현 결정이며 추후 확장 가능.

## 1. 문법 (사용자가 입력하는 텍스트 표현)
두 형태 중 하나의 규칙만 제출:
```
formula = 2*n+1
```
```
initial = 16
next = prev+5+2*(n-1)
```
- n은 계산 중인 항의 번호(1부터). next에서 첫 초기값이 하나이면 n=2부터. initial=[x,y]는 두 초기값을 의미하고 n=3에서 next 시작. 초기값은 정수 리터럴 1~2개, 0~99, 무료. 다항식 등에서 n-1이 이전 항 번호다.
- prev=a[n-1], prev2=a[n-2]. prev2는 초기값 2개 때만 사용. formula에서 prev/prev2 금지. 숨은 상태나 사용자 정의 함수 금지.

```ebnf
rule       = "formula" "=" expr | "initial" "=" init NEWLINE "next" "=" expr ;
init       = signedInt | "[" signedInt "," signedInt "]" ;
expr       = "if" bool "then" expr "else" expr | sum ;
sum        = product { ("+"|"-") product } ;
product    = power { ("*"|"/"|"%") power } ;
power      = unary [ "^" unsignedInt ] ;
unary      = "-" unary | primary ;
primary    = unsignedInt | "n" | "prev" | "prev2" | "(" expr ")" | function "(" expr ")" ;
bool       = orExpr ;
orExpr     = andExpr { "or" andExpr } ;
andExpr    = notExpr { "and" notExpr } ;
notExpr    = "not" notExpr | "(" bool ")" | predicate | sum comparator sum ;
comparator = "=="|"!="|"<"|"<="|">"|">=" ;
predicate  = ("isPrime"|"isEven"|"isOdd") "(" expr ")" ;
function   = "abs"|"floor"|"ceil"|"sqrt"|"digitSum"|"digitCount"|"reverseDigits"|
             "prime"|"divisorCount" ;
```
괄호 우선; 거듭제곱은 단항 음수보다 낮은 위 문법의 우선순위를 따른다(즉 -2^2는 (-2)^2; UI에서 명시 괄호를 안내). 연속 거듭제곱 금지. if는 선택된 분기만 평가; 논리 and/or는 단락 평가. 코드·파일·시간·난수·외부 API·배열 인덱싱·루프·문자열·사용자 정의 함수 없음. 주석 미지원. 공백은 의미 없음(초기값/next 분리 제외). 벡터 직접 제출 및 카드 숫자 나열을 통한 우회 금지.
- 조건에 n을 특정 위치(n==7, n>8, n<=5 등)와 직접 비교하는 AST 형태 및 반대 방향 비교는 금지(예외표 방지). n%k==r 같은 주기적 조건 가능. 우회 가능한 동치식까지 자동 판별할 수는 없음. 조건 분기 최대 1개(등록 규칙), 임의 숫자 나열 금지. 가설은 최대 2개 분기 허용. 규칙 작성 검증은 허용 문법을 기준으로 일관되게 처리하고 모호한 의도 판정으로 임의 거절하지 않는다.
- 첫 두 항을 직접 지정하는 것은 점화식을 위한 초기값(예외표가 아님). 사용되지 않는 초기값도 제한된 2항 범위로만 허용.

## 2. 정확한 의미/평가
정수/기약 유리수(BigInt 분자·양의 분모) 사용. JS Number/부동소수점 비교 및 eval/new Function 금지.
- n, 양의 숫자, prev는 정확한 정수. +,-,*,/는 유리수 연산. 0으로 나누기 오류.
- %는 두 정수만 허용, 양수 모듈 m에 대한 0..m-1의 유클리드 나머지.
- ^는 리터럴 지수 0..8, 0^0 정의 불가. sqrt는 비음수 유리수의 정확한 유리수 제곱근만 허용(무리수 결과 오류). floor/ceil은 수학적 정의. abs 절댓값.
- digitSum, digitCount, reverseDigits는 비음수 정수의 10진 표현. 0의 digitCount=1, reverseDigits(120)=21.
- prime(k) 는 1부터 시작하는 k번째 소수(k=1→2). k∈[1,1000]. isPrime(x)는 정수 x<2이면 false, x>1,000,000은 평가 한계 오류. isEven/isOdd는 정수 대상. divisorCount(x)는 양의 정수 1..1,000,000에 대한 양의 약수 개수.
- 최종 각 항은 정확한 정수여야 함(중간 유리수 허용). 1..23 전부 계산, 0..99 밖의 항도 수학적으로 유효하며 실제 플레이 시 카드 공개는 불가능. 범위 밖의 항을 가진 규칙이라고 무조건 무효화하지 않는다.
- 정확한 동치 비교: 등록 벡터와 가설 벡터의 길이=23, 모든 BigInt 값 동일(또는 정규 십진 문자열 동일). 공개된 접두사만 같은 것은 불일치. 24항 이후는 미검사.
- 제한: 입력 UTF-8 4096바이트, AST 128노드, 깊이 24, 정수 리터럴 절댓값≤99(초기값 0~99), 약수/소수 함수 상한, 분자/분모 최대 256비트, 연산 한도 10,000 기본 평가 단계/규칙 및 별도 작업 시간 제한(서버 격리 워커에서 250ms 기본). 오류 코드와 위치 반환, 비밀 내용 로그 금지.
- 반례: formula=1/(n-7)은 정수 조건 또는 7항 0나누기로 무효. formula=2^n은 지수가 리터럴이 아니므로 문법상 무효(거듭제곱 반복은 점화식으로 표현 가능).

## 3. 복잡도 비용
AST에서 실제 사용한 연산/참조를 출현 횟수로 합산, 서로 다른 정수 리터럴 값은 한 번씩 1점. n은 무료. 괄호·선언·초기값 무료.
| 연산 | 비용 |
|---|---:|
| +, -, *, /, 단항 -, abs | 각각 1 |
| %, ^, sqrt, floor, ceil | 각각 2 |
| prev, prev2 | 출현마다 1 |
| 비교 연산, and, or, not | 각각 1 |
| if/then/else | 구조당 2 |
| isPrime, isEven, isOdd, prime, divisorCount | 각각 3 |
| digitSum, digitCount, reverseDigits | 각각 2 |
| 서로 다른 정수 리터럴 | 각각 1(초기값 제외) |

signed 숫자 리터럴(예: -3)은 파서에서 단일 정수 리터럴로 정규화하되, -(expr)은 단항 연산 1점. 지수도 리터럴 비용에 포함. 동일 상수는 부호까지 포함해 비교. 최초 입력을 정규 AST로 변환(괄호 제거, 리터럴 부호 처리). **일반 동치 수식 중 전역 최소 복잡도를 증명하는 것은 MVP 범위 밖이다.** 예측 가능한 득점을 위해 등록 AST 비용을 공식 비용으로 사용하고, 쓸데없는 계산은 비용 증가(득점 감소). 명백한 우회는 향후 정규화 규칙 추가로 처리한다. 비용>12 등록 거절. 가설 제출에는 12점 상한을 적용하지 않되 안전 한계 유지. 실제 비용은 상대에게 직접 공개하지 않는다. 정상 공개 득점량을 통해 구간 추론은 가능.

예시:
| 규칙 | 계산 | 비용 / 득점 |
|---|---|---|
| formula=n | 무료 | 0 / 5 |
| formula=2*n+1 | 곱1+합1+리터럴2 | 4 / 4 |
| initial=3; next=prev+2 | 이전항1+합1+리터럴1 | 3 / 4 |
| formula=n^2 | 제곱2+리터럴1 | 3 / 4 |
| initial=16; next=prev+5+2*(n-1) | 이전항1+산술4+서로 다른 상수3 | 8 / 2 |
| initial=12; next=prev+digitSum(prev) | 이전항2+합1+자릿수2 | 5 / 3 |
| initial=6; next=if prev%2==0 then prev/2 else 3*prev+1 | 참조3+나머지2+비교1+분기2+산술3+상수4 | 15 / 등록 불가 |
위 마지막 콜라츠 예시는 문법으로 표현 가능하지만 현재 비용 예산을 초과하는 예시. 이전 시뮬레이션의 약식 비용과 이번 DSL 비용은 다를 수 있다.

## 4. API 모듈
parseRule(source) → AST | ParseError
validateAst(ast, mode: REGISTER|GUESS) → ValidationResult
complexity(ast) → integer
evaluate(ast, length=23) → string[] (정규 십진 정수)
equivalent(aVector,bVector) → boolean
preview(ast, ownHand) → private {vector,cost,rate,playablePrefix,skipPlan}
미리보기의 skipPlan은 특정 정책의 추천(보유 카드를 우선, 없으면 생략); 플레이어가 전략적으로 보유한 항을 생략할 수 있어 최적성을 보장하지 않는다. 규칙 확정 시 적어도 첫 항 카드가 패에 존재해야 한다. 가설은 손패 확인하지 않는다.

## v0.2
CONFIRMED 정수·유리수 AST 평가와 등록 문법을 유지한다. 단판은 23항, 세트전은 처음 10항 전체가 정의되고 일치해야 한다. 9·10항은 게임 중 진행하지 않는다. CANDIDATE 등록 상한 10. EXPERIMENTAL 상한 8/12 및 분기 추가 1/2는 기존 AST 비용 외에 if 포함 식 전체에 한 번 적용한다.
