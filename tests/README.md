# Bộ Kiểm Thử Tự Động Toàn Dự Án (`tests/`)

Dự án có **4 tầng kiểm thử tự động** bao phủ từ đơn vị thuật toán, tuân thủ giao ước `src/contracts/` cho tới tích hợp xuyên ngôn ngữ (Python ↔ TypeScript/NestJS):

1. **AI Service Tests (`tests/ai_service/` — 11 tests):**
   ```powershell
   python -m unittest discover -s tests/ai_service -p "test_*.py" -v
   ```
2. **Backend NestJS Tests (`tests/backend/backend.test.mjs` — 3 suites):**
   ```powershell
   cd src/modules/backend; npm test
   ```
3. **Frontend & Mobile PWA Tests (`tests/frontend/frontend.test.mjs` — 4 suites):**
   ```powershell
   cd src/modules/frontend; npm test
   ```
4. **Cross-Module 6-Scenario E2E & Benchmark (`tests/e2e/e2e_6_scenarios.test.mjs`):**
   ```powershell
   node --test tests/e2e/e2e_6_scenarios.test.mjs
   ```
