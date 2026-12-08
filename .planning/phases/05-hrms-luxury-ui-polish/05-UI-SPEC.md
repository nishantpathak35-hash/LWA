# UI Design Contract — Phase 05: Luxeworx Atelier HRMS & ERP Polish

## 1. Design Identity
- **Aesthetic**: Warm Architectural Luxury (`#FAFAFA` / `#111113` zinc surfaces, `#D19A2E` warm gold primary accent, crisp `1px` `#E4E4E7` / `#27272A` borders).
- **Zero Vibecoded Patterns**:
  - Zero `window.alert()` or `window.confirm()` in user-facing flows; all feedback uses in-app toast banners (`showToast(msg, 'success' | 'error')`) and styled confirmation `<Dialog>` modals.
  - Zero raw Unicode emojis (`🚫`, `🎉`, `⚠️`) in UI chrome; use `lucide-react` icons at consistent `w-4 h-4` / `w-5 h-5` stroke weights.
  - Zero redundant stacked headers or boilerplate `"Enterprise v2.0"` badges.

## 2. Layout & Navigation Contract
- **Standalone `/hrms` (`HrmsStandaloneShell`)**: Single top header with active section title, workspace switcher (`HR Suite` / `My Space`), notifications, and theme toggle; `HrmsView` renders only a compact right-aligned action strip (`Refresh`, `Add Employee`).
- **Embedded PTS HRMS (`HrmsView`)**: Clean single-line title (`HRMS & Workforce`), refined category tabs (`border-b` underline/segmented look instead of noisy double pill rows).
- **Modals**: Complex multi-section modals (`Add / Edit Employee`, `Manage HRMS Access`) use sticky headers with numbered section tabs, scrollable bodies, and sticky footers with `Cancel` + primary `Save` action always visible.

## 3. Verification
- All existing and new unit tests pass (`npm test`).
- Production build passes (`npm run build`).
