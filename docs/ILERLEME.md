# İlerleme

| Faz | Durum | Not |
|---|---|---|
| 0 | tamamlandı (2026-12-12) | pnpm monorepo, Vite 8 + React 19 + R3F, Tailwind 4 + shadcn, ESLint/Prettier, Vitest, Playwright, Hono API, skill'ler ve MCP'ler |
| 1 | başlamadı | PlanJSON + 3D ev üretimi |

## Faz 0 özeti
- Paketler: `apps/web` (Vite, boş R3F sahnesi), `apps/api` (Hono, `GET /api/health`, port 8787), `packages/plan-core` (şimdilik `planToWorld` koordinat yardımcısı + test).
- `pnpm dev` web (5173) + api (8787) birlikte; Vite `/api` isteklerini api'ye yönlendirir.
- Kurulan skill'ler (`.claude/skills/`): enzed/r3f-skills (11), cloudai-x/threejs-skills (13), openaec `threejs-impl-ifc-viewer`. Hepsinin SKILL.md'si incelendi; yalnızca doküman, betik/hook yok.
- MCP'ler (yerel kapsam, `~/.claude.json`): serena, blender, context7, playwright (eklenti olarak zaten vardı).

## Açık sorunlar
- Blender MCP için Blender içinde `blender-mcp` eklentisinin (addon.py) kurulup "Connect" edilmesi gerekiyor (kullanıcı adımı).
- Ana bundle 330 KB gzip (bütçe < 600 KB); three şimdilik ana chunk'ta. Faz 3/5'te lazy chunk'lara bölünecek.
- COOP/COEP header'ları (onnxruntime çoklu thread) Faz 5'te eklenecek.
- Context7 eklenti sürümü (`plugin:context7`) kimlik doğrulama istiyor; proje kapsamındaki `context7` MCP'si ve `ctx7` CLI çalışıyor.
