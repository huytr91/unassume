# Cài đặt unassume

Skill này **không cần API key, không cần model riêng**: phần sinh nháp dùng
model của host (ChatGPT, Claude, Cursor, Antigravity, Codex…), phần kiểm
chứng là script Python 3 (chỉ dùng stdlib) chạy local. Yêu cầu duy nhất khi
cài dạng thư mục: máy có `python3`.

## Tương thích

| Host | Dạng cài | Cổng cứng (hook) |
|---|---|---|
| ChatGPT | Upload zip qua Plugins → Skills (plan có Skills) hoặc custom GPT (fallback) | Không — chỉ tầng mềm + validator khi agent tự gọi |
| Claude | Claude Code: thư mục skills; claude.ai/desktop: Upload a skill | Có mẫu hook `PreToolUse` cho Claude Code |
| Cursor | Thư mục skills (`.agents/skills/`, `.cursor/skills/`…) | Không có mẫu hook — dùng validator `--gate` chạy tay/agent gọi |
| Antigravity | Thư mục skills (`.agents/skills/` workspace, `~/.gemini/config/skills/` global) | Không có mẫu hook — dùng validator `--gate` chạy tay/agent gọi |
| Codex (bonus) | Thư mục skills `.agents/skills/`; dùng chung Plugin Directory với ChatGPT | Không có mẫu hook — dùng validator `--gate` chạy tay/agent gọi |
| GitHub Copilot (bonus) | Thư mục skills `.agents/skills/` | Không có mẫu hook — dùng validator `--gate` chạy tay/agent gọi |

> **Nói thẳng về cổng cứng:** hiện chỉ có mẫu hook chạy sẵn cho **Claude
> Code**. Các host khác dùng được đầy đủ tầng skill (nháp + nhãn + ledger) và
> validator `--gate` do agent gọi hoặc bạn chạy tay trước khi thực thi —
> không có hook tự động khoá tool call. Đừng hiểu bảng trên là hook chạy
> được mọi nơi.

## Cài nhanh bằng skills CLI (mọi host thư mục)

Sau khi repo `huytr91/unassume` đã public dạng skill:

```bash
npx skills add huytr91/unassume --skill unassume
```

Riêng Antigravity, chỉ định đích:

```bash
npx skills add huytr91/unassume -a antigravity
```

## Cài thủ công theo host

Giải nén `unassume-skill.zip` sẽ được thư mục `unassume/`. Với các host dạng
thư mục, thả nguyên thư mục đó vào đúng vị trí:

| Host | Cấp project | Cấp cá nhân (mọi project) |
|---|---|---|
| Claude Code | `.claude/skills/unassume/` | `~/.claude/skills/unassume/` |
| Codex | `.agents/skills/unassume/` | `~/.agents/skills/unassume/` (một số bản dùng `~/.codex/skills/`) |
| Cursor | `.agents/skills/unassume/` hoặc `.cursor/skills/unassume/` | `~/.agents/skills/unassume/` hoặc `~/.cursor/skills/unassume/` |
| Antigravity | `<project>/.agents/skills/unassume/` (bản cũ `.agent/skills/` vẫn được hỗ trợ) | `~/.gemini/config/skills/unassume/` (app/CLI/IDE cùng đọc; IDE bản cũ dùng `~/.gemini/antigravity/skills/`) |
| GitHub Copilot | `.agents/skills/unassume/` | `~/.agents/skills/unassume/` |

`.agents/skills/` là vị trí canonical — Codex, Cursor, Copilot và
Antigravity cùng đọc; Cursor còn đọc thêm `.claude/skills/` và
`.codex/skills/` để tương thích.

Ví dụ, cho Codex/Cursor/Copilot/Antigravity ở cấp project:

```bash
unzip unassume-skill.zip -d .agents/skills/
# -> .agents/skills/unassume/SKILL.md ...
```

Cho Claude Code:

```bash
unzip unassume-skill.zip -d .claude/skills/
```

Cách kích hoạt sau khi cài thư mục: skill tự nạp theo `description` khi brief
thiếu chi tiết (xem mục "Cách dùng hằng ngày" ở cuối). Riêng Codex có thể gọi
tường minh bằng `$unassume`.

### Claude (claude.ai / Claude desktop)

Không dùng thư mục: vào **Customize → Skills → Upload a skill**, upload file
zip của thư mục skill (`unassume-skill.zip`). Tính năng Skills tuỳ plan —
plan chưa có Skills thì dùng đường ChatGPT fallback bên dưới với custom GPT
tương tự (dán `SKILL.md` vào Instructions, upload file trong `scripts/` làm
Knowledge, bật Code Interpreter).

### ChatGPT

Skills trên ChatGPT hiện có ở các plan **Business / Enterprise / Healthcare /
Edu** (workspace phải bật Skills): vào **Plugins → Skills → Create → Upload
from your computer**, upload file zip của thư mục skill. Codex dùng chung
Plugin Directory với ChatGPT.

Plan chưa có Skills thì dùng **fallback custom GPT**:

1. Tạo custom GPT, dán toàn bộ nội dung `SKILL.md` vào mục **Instructions**.
2. Upload các file trong `scripts/` (và `schema/` nếu muốn) vào mục
   **Knowledge**.
3. Bật **Code Interpreter** để GPT chạy được validator bằng Python.

> Fallback này là **tầng mềm thuần tuý**: không có hook cổng cứng, không có gì
> khoá được hành động thực thi — GPT làm theo instruction đến đâu hay đến đó.
> Muốn cổng cứng thật, dùng Claude Code (có hook mẫu) hoặc host thư mục +
> validator `--gate` chạy trước khi thực thi.

## Đăng ký cổng thực thi cho Claude Code (tuỳ chọn nhưng nên có)

Tầng skill + validator chạy được ngay khi cài. Muốn cổng **cứng** — hook
khoá tool call `Bash` nguy hiểm (push, deploy, `rm`, cron, publish…) khi
ledger còn slot `S` chưa chốt — thì đăng ký hook:

1. Mở file `hooks/claude-code-settings.example.json` trong thư mục skill,
   thay `/ABSOLUTE/PATH/TO` bằng đường dẫn tuyệt đối thật tới thư mục
   `unassume/` đã cài.
2. Gộp snippet `hooks` đó vào `.claude/settings.json` của project (hoặc
   `~/.claude/settings.json` nếu muốn áp mọi project).
3. Ledger mặc định được tìm ở `<thư mục làm việc>/.unassume/ledger.json`.
   Nếu để ledger ở chỗ khác, đặt biến môi trường `UNASSUME_LEDGER` trỏ tới
   file ledger đó.

Hành vi của hook: lệnh `Bash` không thuộc nhóm thực thi → cho qua im lặng;
lệnh thuộc nhóm thực thi → kiểm ledger, qua cổng thì cho chạy, chưa qua
(kể cả ledger mất/không hợp lệ — fail-closed) thì trả `permissionDecision:
"deny"` kèm danh sách slot `S` chưa chốt.

Host khác Claude Code: không có hook mẫu. Trước hành động thực thi, tự chạy
validator ở chế độ cổng (xem lệnh `--gate` ở mục kiểm tra dưới đây) — qua
được (exit 0) mới làm.

## Kiểm tra sau khi cài

Chạy thử trên example đóng gói sẵn — không cần brief thật:

```bash
cd <nơi cài>/unassume/examples/brief-08-backup
python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt
# kỳ vọng: VALID

python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt --gate
# kỳ vọng: GATE BLOCKED (exit 3)

cd ../..
python3 -m unittest discover -s tests
# kỳ vọng: Ran 9 tests — OK
```

## Cách dùng hằng ngày

Không cần gọi lệnh đặc biệt: khi brief có chi tiết bị thiếu mà agent sắp
phải tự điền (build, viết spec/plan/flow, cấu hình, copy…), skill tự kích
hoạt theo `description` của nó. Agent sẽ:

1. Ra nháp ngay, chỗ tự điền có nhãn `[ASSUMED]` / `[UNDECIDED]`.
2. Ghi ledger vào `.unassume/ledger.json` trong thư mục làm việc và tự chạy
   validator trước khi trình nháp.
3. Khi sắp thực thi hành động không quay đầu được, chạy validator `--gate`;
   nếu bị chặn, nó trình các slot `S` chưa quyết để bạn chốt, cập nhật
   ledger rồi mới chạy tiếp.
