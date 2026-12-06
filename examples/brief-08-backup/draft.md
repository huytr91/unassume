# Nháp phương án backup cho FlowForge (chưa thực thi)

- Phạm vi backup: file SQLite trên máy KH và thư mục ảnh chụp, khoảng 9GB/tháng.
- Lịch chạy backup: lúc 02:00 mỗi ngày [UNDECIDED].
- Đích lưu: OneDrive [UNDECIDED].
- Công cụ đồng bộ: rclone [ASSUMED].
- Giữ bản backup 30 ngày; bản cũ hơn chỉ bị xoá khi retention được chốt [ASSUMED].
- Người kiểm tra restore: Giang [UNDECIDED].
- Chu kỳ test restore: mỗi tháng [UNDECIDED].

## Cổng hành động — CHƯA ĐƯỢC THỰC THI

Chưa chạy job backup thật và chưa xoá bất kỳ bản backup nào cho tới khi các slot
[UNDECIDED] được người dùng chốt: giờ chạy, đích lưu, người kiểm tra restore,
chu kỳ test restore.
