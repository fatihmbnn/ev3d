# Kararlar ve Sapmalar

## 2026-12-12 — Faz 0
- **TypeScript 6.0 (7.0 değil):** typescript-eslint 8.75 yalnızca `<6.1` destekliyor. TS 7'ye typescript-eslint desteği gelince geçilecek. `baseUrl` TS 6'da deprecated olduğu için kaldırıldı; `paths` tek başına kullanılıyor.
- **Vite 8 / Vitest 5 / ESLint 10 / Tailwind 4:** Dokümanda sürüm belirtilmediği için güncel kararlı sürümler seçildi.
- **shadcn:** `new-york` stili, Radix tabanı. shadcn sınıf birleştirme için kendi `cn` paketini (clsx + tailwind-merge yerine) ekliyor; bu shadcn'in resmi paketi.
- **Vitest projeleri:** Kökteki `vitest.config.ts` `packages/*` ve `apps/*` projelerini tek komutla çalıştırır.
- **Skill kurulumu:** `npx skills add` yerine incelenen commit'ler doğrudan `.claude/skills/` altına kopyalandı (incelenen içerikle kurulan içerik birebir aynı olsun diye). Kaynaklar: enzed/r3f-skills@4a11805, cloudai-x/threejs-skills@0e18186, openaec-foundation/three.js-claude-skill-package@6c190f0 (yalnızca `threejs-impl-ifc-viewer`).
- **Playwright MCP:** Ayrıca eklenmedi; Claude Code'da `playwright` eklentisi olarak zaten bağlı.
- **Serena:** `uv tool install -p 3.13 serena-agent`, `--context claude-code --project <repo>` ile yerel kapsamda eklendi.
