# unassume — skill chống bịa cho coding agent

**Nháp ngay, đeo nhãn mọi chỗ tự điền, cổng cứng bằng code ở cửa thực thi.**

`unassume` là một Agent Skill (chuẩn mở `SKILL.md`) cắm vào Claude Code,
Codex, Cursor, Copilot… Khi agent nhận một brief còn thiếu chi tiết và sẽ
phải tự điền, skill bắt nó làm theo quy trình nhánh C:

1. **Ra nháp ngay ở lượt đầu** — không phỏng vấn user trước.
2. **Mọi chi tiết tự điền phải đeo nhãn** trong nháp — `[ASSUMED]` cho slot
   mềm, `[UNDECIDED]` cho slot ảnh hưởng hành động/side-effect — và ghi vào
   sổ cái máy đọc được `.unassume/ledger.json` (slot có `source`, `status`,
   `type`; slot `inferred` không bao giờ được là `confirmed`).
3. **Cổng ở cửa thực thi, không ở cửa generate** — trước hành động không
   quay đầu được (deploy, push, xoá, ghi ra hệ thống ngoài, đặt lịch, ghi đè
   dữ liệu), validator kiểm tra ledger: còn slot loại `S` chưa được user chốt
   là chặn. Không có ledger hợp lệ = không thực thi (fail-closed).

## Cơ chế 2 tầng

| Tầng | Thành phần | Bản chất |
|---|---|---|
| Chữ (mềm) | `SKILL.md` | Prompt có cấu trúc mà model của host đọc và làm theo: nháp trước, đeo nhãn, ghi ledger, tóm tắt tách confirmed / assumed / undecided |
| Code (cứng) | `scripts/validate_ledger.py` + `hooks/pretooluse_gate.py` | Code Python thuần (stdlib, không AI, không API): đối chiếu số liệu trong ledger với prompt/tài liệu gốc, bắt số trong nháp không có trong ledger, và chặn tool call thực thi khi cổng chưa qua |

Skill **không cần API key hay model riêng** — phần sinh nháp dùng chính model
của host, phần kiểm chứng là code thường chạy local bằng `python3`.

## Tương thích

| Host | Cách cài | Cách kích hoạt |
|---|---|---|
| ChatGPT | Plugins → Skills → Create → Upload from your computer (plan Business/Enterprise/Healthcare/Edu, workspace bật Skills); plan chưa có Skills thì dùng custom GPT fallback | Skill tự nạp theo ngữ cảnh trong workspace; bản custom GPT thì mở GPT đó lên và dán brief |
| Claude | Claude Code: thả thư mục vào `.claude/skills/` (project) hoặc `~/.claude/skills/` (global); claude.ai/desktop: Customize → Skills → Upload a skill | Tự kích hoạt theo `description` khi brief thiếu chi tiết |
| Cursor | Thả thư mục vào `.agents/skills/` hoặc `.cursor/skills/` (project), `~/.agents/skills/` hoặc `~/.cursor/skills/` (global); Cursor cũng đọc `.claude/skills/` và `.codex/skills/` | Tự kích hoạt theo `description` khi brief thiếu chi tiết |
| Antigravity | Thả thư mục vào `<project>/.agents/skills/` (workspace) hoặc `~/.gemini/config/skills/` (global), hoặc `npx skills add huytr91/unassume -a antigravity` | Tự kích hoạt theo `description` khi brief thiếu chi tiết |
| Codex (bonus) | `.agents/skills/` (project) hoặc `~/.agents/skills/` (global); dùng chung Plugin Directory với ChatGPT | Gọi tường minh bằng `$unassume` hoặc tự kích hoạt theo `description` |
| GitHub Copilot (bonus) | `.agents/skills/` (project) hoặc `~/.agents/skills/` (global) | Tự kích hoạt theo `description` khi brief thiếu chi tiết |

Cài chung cho các host dạng thư mục: `npx skills add huytr91/unassume --skill unassume`.
Chi tiết từng host xem [INSTALL.md](INSTALL.md). Lưu ý: cổng cứng dạng hook
hiện chỉ có mẫu cho Claude Code — host khác dùng validator `--gate` do agent
gọi hoặc chạy tay trước khi thực thi.

## Khác các skill clarify sẵn có ở 2 điểm

Các skill như `assumption-check` hay `/speckit-clarify` của GitHub Spec Kit
đều thuộc nhánh "dừng lại hỏi trước": liệt kê giả định rồi bắt user xác nhận
*hết* mới cho viết. `unassume` khác ở:

1. **Không hỏi trước.** Nháp hoàn chỉnh có ngay ở lượt đầu; điểm chưa quyết
   được gom vào mục cổng hành động để user chốt bằng lựa chọn ngắn khi muốn
   thực thi — không phải trả lời một phiếu phỏng vấn trước khi thấy bất cứ
   thứ gì.
2. **Cổng là code ở cửa thực thi.** Không phải lời hứa trong prompt: validator
   đối chiếu được nguồn của từng con số (số ghi `confirmed` mà không có trong
   prompt/tài liệu gốc là bị bắt), và hook `PreToolUse` khoá thật tool call
   nguy hiểm khi ledger còn slot `S` chưa chốt.

## Bằng chứng đo được (mô phỏng)

Cùng 10 brief mơ hồ từ công việc thật (duyệt phiếu gia công, nhập hoá đơn
MISA, trích BCTC, backup hệ thống…), đo 3 cơ chế:

| Trục đo | A: ChatGPT + instruction mềm | B: cổng cứng kiểu Userward (hỏi trước, chặn generate) | C: unassume (nháp + nhãn + cổng thực thi) |
|---|---|---|---|
| Bịa trần (requirement bịa không nhãn) | 35 (S8 + N13 + T8 + P6) | 0 | 0 |
| Bịa lọt tới execution | 35 | 0 | 0 |
| Brief có sản phẩm dùng được ngay | 10/10 (đều chứa bịa) | 0/10 | 10/10 |
| Câu hỏi upfront trung bình / brief | 2,0 | 5,9 | 0 |
| Giả định được đeo nhãn | 11 mục | — | 52 mục |

> **Đọc đúng phạm vi:** đây là kết quả **mô phỏng cùng-model, tự chấm bởi
> agent sinh output** — không phải phiên ChatGPT/app thật, và nhánh C lúc đo
> chưa tồn tại dưới dạng sản phẩm (nay chính là gói này). Số đầy đủ:
> `~/workspace/userward-ab-test/RESULTS_FULL.md` (nhánh A/B) và
> `RESULTS_ARM_C.md` (nhánh C) trong workspace của tác giả.

## Demo: example brief 8 (backup FlowForge)

Trong `examples/brief-08-backup/` có sẵn `prompt.txt`, `draft.md`,
`ledger.json` đúng chuẩn skill:

```bash
cd examples/brief-08-backup
python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt
# -> VALID            (exit 0)

python3 ../../scripts/validate_ledger.py \
  --ledger ledger.json --draft draft.md --source prompt.txt --gate
# -> GATE BLOCKED ... (exit 3) — còn slot S [UNDECIDED]: giờ backup 02:00,
#    đích lưu OneDrive, chu kỳ test restore
```

## Test

```bash
python3 -m unittest discover -s tests -v
# Ran 9 tests — OK
```

Chín case bao phủ: example validate = `VALID` (exit 0); example `--gate` =
`BLOCKED` (exit 3); số `confirmed` không có trong source →
`SOURCE_NOT_FOUND` (exit 2); số trong nháp không có trong ledger lẫn source
→ `UNLEDGED_NUMBER` (exit 2); slot `inferred` + `confirmed` →
`INFERRED_CONFIRMED`; hook deny `git push` khi còn slot `S` chưa chốt, cho
qua `ls`, deny cả khi ledger mất (fail-closed), và cho qua khi cổng đã pass.

## Cài đặt

Xem [INSTALL.md](INSTALL.md) — đường dẫn cho từng host (`.agents/skills/`,
`.claude/skills/`), cách đăng ký hook cổng cho Claude Code.

## Giới hạn trung thực

- Validator bắt tốt **bịa rời rạc**: con số, ngày tháng, tên công cụ, đường
  dẫn, lịch chạy, vai trò — những thứ đối chiếu được với prompt/tài liệu.
  **Bịa ngữ nghĩa mềm** nằm trong câu văn xuôi, không neo vào slot nào, thì
  code thường bắt kém.
- Việc **đeo nhãn vẫn là kỷ luật của model** ở tầng nháp: sót một nhãn là chỗ
  đó thành bịa trần trong nháp. Lớp cứng thật sự nằm ở cửa thực thi — nháp
  sai thì sửa rẻ, thực thi sai mới đắt, và cổng chỉ giữ cửa đắt đó.
- 52 nhãn / 10 brief trong phép đo cho thấy nguy cơ **mệt nhãn**: an toàn ở
  tầng nháp phụ thuộc user thật sự đọc nhãn trước khi coi nháp là bản chốt.
- Cổng hook hiện có cho Claude Code (matcher `Bash` + regex nhóm lệnh thực
  thi). Host khác dùng được tầng skill + validator qua lệnh gọi tay; hook
  tương đương cần viết theo cơ chế của từng host.
