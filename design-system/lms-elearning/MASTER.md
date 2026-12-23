# MASTER DESIGN SYSTEM — LMS E-Learning (`lms-elearning`)
> **Generated & Governed by:** `UI/UX Pro Max` × `Impeccable` × `Airbnb DLS` × `Multi-Theme Engine`
> **Hierarchy Rule:** This file is the Single Source of Truth for all pages. Page-specific files in `design-system/lms-elearning/pages/*.md` extend or override specific layout rules for their respective routes.

---

## 1. Product Profile & Aesthetic Direction

- **Domain:** Next-Generation SaaS Academic LMS (Curricula / Learning Paths, Cohorts, Courses, Classes, Interactive Lesson Studio, Question/Exam Banks & Learner Portal).
- **Primary Aesthetic Archetype:** **Trenning SaaS LMS Ergonomics** × **EduDigital Clean Data Surfaces** × **Impeccable Editorial Clarity**.
- **Color Discipline:** Preserve the project's original **Azure Blue & White** palette (`--brand-primary: #0170F0`, `--bg-canvas: #FFFFFF`, `--bg-shell-canvas: #F5F7FB`, `--bg-surface: #FFFFFF`, `--border-subtle: #E6EAF0`). Never import Trenning's purple/violet colors.
  - **Daylight Mode (`airbnb-light`):** Crisp white cards (`#FFFFFF`) over `#F5F7FB` canvas, slate ink (`#1E293B`), and Azure Blue (`#0170F0`) primary actions.
  - **Learning / Cinema Mode (`cinema-dark`):** Restful warm obsidian surfaces (`#121214` / `#1A1A1E`) with Sky Focus (`#38BDF8`) progress feedback.

---

## 2. Master Token Matrix

### 2.1. Color Palette (3-Tier Semantic Tokens)

| Semantic Token | Light (`airbnb-light`) | Dark (`cinema-dark`) | Babu Theme (`babu-academy`) | Usage |
| :--- | :--- | :--- | :--- | :--- |
| `--bg-canvas` | `#FFFFFF` | `#121214` | `#FFFFFF` | Root page background |
| `--bg-shell-canvas` | `#F5F7FB` | `#121214` | `#F4F9F9` | App shell main content backdrop |
| `--bg-surface` | `#FFFFFF` | `#1A1A1E` | `#FFFFFF` | Elevated cards, modals, sticky panels |
| `--bg-surface-subtle` | `#F8FAFC` | `#222228` | `#F4F9F9` | Filter pills, secondary blocks, code blocks |
| `--bg-surface-hover` | `#F1F5F9` | `#2A2A32` | `#E8F3F2` | Hover state for interactive rows/items |
| `--text-primary` | `#1E293B` | `#F5F5F7` | `#182625` | Headings, course titles, primary copy |
| `--text-secondary` | `#475569` | `#C8CAD0` | `#586E6C` | Instructor names, metadata, subtitles |
| `--text-muted` | `#64748B` | `#A1A1AA` | `#506664` | Placeholders, disabled text, captions |
| `--border-subtle` | `#E6EAF0` | `rgba(255,255,255,0.08)` | `#E2ECEB` | Hairline dividers, syllabus row borders |
| `--border-strong` | `#CBD5E1` | `rgba(255,255,255,0.16)` | `#C8D9D7` | Input borders, search pill border, secondary buttons |
| `--brand-primary` | `#0170F0` | `#0170F0` | `#006E72` | Primary CTA ("Tạo mới", "Lưu", "Điểm danh") |
| `--brand-primary-hover` | `#015486` | `#0369A1` | `#00575A` | Primary CTA hover state |
| `--accent-learning` | `#0D9488` | `#38BDF8` | `#0284C7` | Progress bars, completed badges, correct quiz state |
| `--accent-streak` | `#D97706` | `#FBBF24` | `#D97706` | Streak flames, alerts, pending reminders |
| `--status-success` | `#047857` | `#34D399` | `#047857` | Passed exam, published, active |
| `--status-warning` | `#B45309` | `#FBBF24` | `#B45309` | Pending approval, draft, warning |
| `--status-danger` | `#DC2626` | `#F87171` | `#DC2626` | Form error, overdue, destructive action |

### 2.2. Typography Scale & Pairing

- **Primary UI & Headings (`--font-sans`):** `'Inter', -apple-system, BlinkMacSystemFont, sans-serif`
- **Long-form Reading / Lesson Notes (`--font-serif`):** `'Source Serif 4', Georgia, serif`
- **Code, Timestamps & Metrics (`--font-mono`):** `'JetBrains Mono', monospace`

| Role | Token | Size (Fluid / Fixed) | Weight | Line Height | Tracking |
| :--- | :--- | :--- | :---: | :---: | :---: |
| Display Hero | `--text-display` | `clamp(2rem, 3.5vw, 3rem)` | `700` | `1.12` | `-0.025em` |
| Page Heading (H1) | `--text-h1` | `clamp(1.625rem, 2.5vw, 2.25rem)` | `600` | `1.20` | `-0.020em` |
| Section Heading (H2) | `--text-h2` | `clamp(1.375rem, 2vw, 1.625rem)` | `600` | `1.28` | `-0.015em` |
| Subsection / Module (H3) | `--text-h3` | `1.125rem` (`18px`) | `600` | `1.35` | `-0.010em` |
| Listing Card Title | `--text-card-title` | `0.9375rem` (`15px`) | `600` | `1.35` | `-0.005em` |
| Body Standard | `--text-body` | `1rem` (`16px`) | `400` | `1.60` | `0` |
| Body Secondary / UI | `--text-sm` | `0.875rem` (`14px`) | `400` / `500` | `1.45` | `0` |
| Micro Badge / Overline | `--text-xs` | `0.75rem` (`12px`) | `600` | `1.30` | `0.04em` |

### 2.3. Spacing, Grid & Radii (4px Base Unit)

- **Spacing Scale:** `4px`, `8px`, `12px`, `16px`, `20px`, `24px`, `32px`, `40px`, `48px`, `64px`, `80px`.
- **Border Radii:**
  - `--radius-xs`: `6px`
  - `--radius-sm`: `8px`
  - `--radius-md`: `12px`
  - `--radius-lg`: `16px` (Standard Course Card image & Sticky Pricing Box)
  - `--radius-xl`: `24px` (Modals, Video theatre frame)
  - `--radius-pill`: `9999px` (Search Pill, Category filter chips, Avatars)
- **Motion Easing:**
  - `--ease-standard`: `cubic-bezier(0.2, 0, 0, 1)` (`200ms`)
  - `--ease-out-expo`: `cubic-bezier(0.16, 1, 0.3, 1)` (`300ms` for drawers/modals)

---

## 3. Core Component Blueprints

### 3.1. Navigation Header & Airbnb Pill Search
- **Height:** `80px` desktop, `64px` mobile. Sticky top with `1px solid var(--border-subtle)` and `backdrop-filter: blur(12px)` only on scroll (`background: color-mix(in srgb, var(--bg-canvas) 92%, transparent)`).
- **Center Pill Search:** `height: 48px` (compact) or `64px` (expanded hero), `border-radius: 9999px`, `border: 1px solid var(--border-strong)`, `box-shadow: var(--shadow-card)`. Hovering elevates shadow to `--shadow-card-hover`.

### 3.2. Course Listing Card (Airbnb Zero-Chrome Pattern)
- **Outer Wrapper:** Transparent background, `border: none`, `box-shadow: none`, `display: flex`, `flex-direction: column`, `gap: 12px`, `cursor: pointer`.
- **Thumbnail Frame:** `aspect-ratio: 16 / 10`, `border-radius: 16px`, `overflow: hidden`, `position: relative`, `background: var(--bg-surface-subtle)`.
- **Meta Layout:**
  - Row 1: Course Title (`15px`, `font-weight: 600`, `--text-primary`, `line-clamp: 1`) + Rating (`★ 4.94`, `14px`, `tabular-nums`, `--text-primary`).
  - Row 2: Instructor & Level (`14px`, `--text-secondary`).
  - Row 3: Duration & Lesson count (`14px`, `--text-secondary`, `tabular-nums`).
  - Row 4: Price (`15px`, `font-weight: 600`, `--text-primary`) + unit (`/ trọn đời` or `/ lộ trình`).

### 3.3. Interactive Buttons & Touch Targets
- **Minimum Touch Target:** `44px × 44px` on all devices.
- **Primary CTA (`.btn-primary`):** Background `var(--brand-primary)`, text `#FFFFFF`, `height: 48px`, `padding: 0 24px`, `border-radius: 8px` (or `9999px` for pill actions), `font-weight: 600`, active state `scale(0.98)`.
- **Secondary Action (`.btn-secondary`):** Background `var(--bg-surface)`, text `var(--text-primary)`, `border: 1px solid var(--text-primary)` (Airbnb high-contrast outline button), `height: 48px`, hover background `var(--bg-surface-subtle)`.

---

## 4. Page-Specific Overrides Index

Check the following files when building specific views:
1. [`pages/course-discovery.md`](./pages/course-discovery.md) — Catalog, Hero Pill Search, Horizontal Category Rail, 4-Column Responsive Course Grid.
2. [`pages/course-detail.md`](./pages/course-detail.md) — Bento Media Header, 62/34 Split Layout, Sticky Right-Rail Enrollment Card, Curriculum Accordion, Verified Reviews.
3. [`pages/learning-player.md`](./pages/learning-player.md) — Cinema Dark Mode Default, 16:9 Theater Video Player, Collapsible Curriculum Drawer, Interactive Quiz & Notes.
5. [`PATTERNS.md`](./PATTERNS.md) — 6 EduDigital Data Patterns + Trenning Wizard, Timeline & Two-Pane Picker React/TSX Blueprints.
