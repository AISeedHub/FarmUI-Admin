# FarmUI Admin — Tổng hợp API mà Frontend sử dụng

Tài liệu này liệt kê chi tiết toàn bộ các API endpoint backend mà Frontend (Admin UI) sử dụng, bao gồm method trong code, endpoint thực tế, request body và response structure. Tất cả các API này được định nghĩa tại [`src/api/services.ts`](file:///c:/Users/Andrew/Documents/Project/FarmUI-Admin/src/api/services.ts).

---

## 1. Cấu hình Chung & Giao thức

- **Base URL** — `VITE_API_BASE_URL` (được đọc từ biến môi trường `import.meta.env.VITE_API_BASE_URL`). Nếu chạy ở môi trường local dev và biến này trống, các request sẽ đi qua Vite proxy.
- **Authorization** — Ngoại trừ endpoint đăng nhập (`POST /auth/login`), mọi request khác đều đính kèm token trong Header:
  ```http
  Authorization: Bearer <access_token>
  Content-Type: application/json
  ```
  Token được lưu trữ và lấy từ `localStorage.getItem('access_token')`. Header này chỉ được gắn ở **một chỗ** — hàm `request()` trong `services.ts` — và hàm đó chỉ nhận path tương đối của FarmBE, nên token không bao giờ đi tới host khác (URL stream camera, Dashboard…).
- **Xử lý lỗi** — Bất kỳ phản hồi HTTP nào không có mã trạng thái dạng 2xx sẽ quăng `ApiError` (giữ `status` và `detail`). Rẽ nhánh theo `status`, không theo text:
  - `401` → xoá token, phát sự kiện `auth:expired` → về trang login một lần, nhớ trang đang mở để quay lại sau khi đăng nhập. Chỉ request mang đúng token hiện tại mới kết thúc phiên (401 đến muộn từ phiên cũ không đá phiên mới).
  - `400` với `detail = "Inactive user"` → đăng xuất và báo tài khoản bị vô hiệu hoá. Các `400` khác chỉ là lỗi thường.
  - `403` → `err.message` là câu "không có quyền" đã dịch, kèm lý do của FarmBE trong ngoặc; không tự retry.
- **Quyền trên UI** — Sau khi đăng nhập, `SessionProvider` đọc `GET /auth/me` + `GET /auth/me/farms` một lần; các màn hình dùng `useSession()` để ẩn thao tác ghi mà role không cho phép. FarmBE vẫn là chốt chặn thật.

---

## 2. Danh sách Endpoint chi tiết theo Resource

### A. Quản lý Trang trại (`farmsApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `farmsApi.getAll` | `GET` | `/farms` | — | `Farm[]` | Lấy toàn bộ danh sách farm. |
| `farmsApi.getById` | `GET` | `/farms/{id}` | — | `Farm` | Lấy thông tin chi tiết một farm theo ID. |
| `farmsApi.create` | `POST` | `/farms` | `Omit<Farm, 'id' \| 'created_at'>` | `Farm` | Tạo mới farm. |
| `farmsApi.update` | `PUT` | `/farms/{id}` | `Partial<Farm>` | `Farm` | Cập nhật thông tin farm. |
| `farmsApi.delete` | `DELETE` | `/farms/{id}` | — | `boolean` | Xóa farm theo ID (trả về trạng thái thành công). |
| `farmsApi.exportConfig` | `GET` | `/farms/{id}/export` | — | `any` (JSON) | Xuất file cấu hình của farm. |
| `farmsApi.clone` | `POST` | `/farms/{sourceFarmId}/clone` | `FarmCloneRequest` | `FarmCloneResponse` | Clone tài nguyên từ farm nguồn sang farm đích. |

---

### B. Quản lý Phân khu (`zonesApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `zonesApi.getByFarm` | `GET` | `/farms/{farmId}/zones` | — | `Zone[]` | Lấy danh sách các zone của một farm. |
| `zonesApi.create` | `POST` | `/zones` | `Omit<Zone, 'id' \| 'created_at'>` | `Zone` | Tạo mới một zone. |
| `zonesApi.update` | `PUT` | `/zones/{id}` | `Partial<Zone>` | `Zone` | Cập nhật thông tin zone. |
| `zonesApi.delete` | `DELETE` | `/zones/{id}` | — | `boolean` | Xóa zone theo ID. |

---

### C. Quản lý Thiết bị (`devicesApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `devicesApi.getByFarm` | `GET` | `/farms/{farmId}/devices` | — | `Device[]` | Lấy danh sách thiết bị thuộc một farm. |
| `devicesApi.getGroupCodes` | `GET` | `/farms/{farmId}/devices/group-codes` | — | `string[]` | Các `group_code` đang dùng trong farm (không trùng, A→Z, không có `null`, tính cả device `is_active=false`). Dùng làm gợi ý cho ô chọn nhóm ở form device. |
| `devicesApi.create` | `POST` | `/devices` | `Omit<Device, 'id' \| 'created_at'>` | `Device` | Tạo mới một thiết bị. `group_code` không gửi hoặc `null` → không nhóm. |
| `devicesApi.update` | `PUT` | `/devices/{id}` | `Partial<Device>` | `Device` | Cập nhật thông tin thiết bị. `group_code: null` → bỏ nhóm; không gửi → giữ nguyên. |

`group_code` chỉ dùng để hiển thị: gom các device cùng loại ở nhiều zone vào một nhóm (vd. Thermal Curtain ở Zone 1–3 → `thermal_curtain`). BE lưu nguyên văn (1–50 ký tự, `""` → 422) nên FE chuẩn hoá bằng `slugifyCode` trước khi gửi. Không có API tạo nhóm: code chỉ tồn tại khi còn ít nhất một device dùng nó.
| `devicesApi.delete` | `DELETE` | `/devices/{id}` | — | `boolean` | Xóa thiết bị theo ID. |

---

### D. Quản lý Thanh ghi (`registersApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `registersApi.getByDevice` | `GET` | `/devices/{deviceId}/registers` | — | `Register[]` | Lấy danh sách thanh ghi của một thiết bị. |
| `registersApi.create` | `POST` | `/registers` | `Omit<Register, 'id' \| 'created_at'>` | `Register` | Tạo mới thanh ghi. |
| `registersApi.update` | `PUT` | `/registers/{id}` | `Partial<Register>` | `Register` | Cập nhật thông tin thanh ghi. |
| `registersApi.delete` | `DELETE` | `/registers/{id}` | — | `boolean` | Xóa thanh ghi. |

---

### E. Quản lý Tài khoản & Phân quyền (`authApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `authApi.login` | `POST` | `/auth/login` | `{ username, password }` | `{ access_token, token_type }` | Đăng nhập hệ thống (không cần token). |
| `authApi.getMe` | `GET` | `/auth/me` | — | `UserResponse` | User đang đăng nhập, gồm `global_role` (`super_admin` \| `user`). |
| `authApi.getUsers` | `GET` | `/users` | — | `UserResponse[]` | Lấy danh sách toàn bộ user trên hệ thống. |
| `authApi.getMyFarms` | `GET` | `/auth/me/farms` | — | `MyFarmResponse[]` | Các farm user hiện tại là thành viên, kèm `role` trong từng farm. Super admin nhận mọi farm với `role = null`. Mọi danh sách/picker farm ngoài các màn hình chỉ-super-admin đều dùng endpoint này (từ wave 2, `GET /farms` chỉ còn cho super admin). |

---

### F. Quản lý Thành viên trong Trang trại (`farmUsersApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `farmUsersApi.create` | `POST` | `/farm-users` | `FarmUserCreate` | `FarmUserResponse` | Gán quyền cho một user vào một farm. |
| `farmUsersApi.getByFarm` | `GET` | `/farms/{farmId}/users` | — | `FarmUserDetail[]` | Lấy danh sách thành viên chi tiết của một farm. |
| `farmUsersApi.update` | `PUT` | `/farm-users/{farmUserId}` | `{ role: 'admin' \| 'operator' \| 'viewer' }` | `FarmUserResponse` | Cập nhật vai trò (role) của thành viên trong farm. |
| `farmUsersApi.delete` | `DELETE` | `/farm-users/{farmUserId}` | — | `boolean` | Xóa thành viên khỏi farm (thu hồi quyền truy cập). |

---

### G. Quản lý Tài khoản Hệ thống (`usersApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `usersApi.getAll` | `GET` | `/users` | — | `UserResponse[]` | Lấy danh sách người dùng. |
| `usersApi.getById` | `GET` | `/users/{userId}` | — | `UserResponse` | Lấy chi tiết thông tin một người dùng theo ID. |
| `usersApi.create` | `POST` | `/users` | `UserCreate` | `UserResponse` | Tạo tài khoản người dùng mới. |
| `usersApi.update` | `PUT` | `/users/{userId}` | `Partial<UserResponse> & { password?: string }` | `UserResponse` | Cập nhật thông tin người dùng (và đổi mật khẩu nếu có truyền). |
| `usersApi.delete` | `DELETE` | `/users/{userId}` | — | `boolean` | Xóa tài khoản người dùng khỏi hệ thống. |

---

### H. Quản lý Tự động hóa (`automationsApi`)

| Tên phương thức | HTTP | Endpoint | Request Body/Query | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `automationsApi.getByFarm` | `GET` | `/farms/{farmId}/automations` | — | `AutomationScene[]` | Lấy danh sách automation của một farm. |
| `automationsApi.update` | `PUT` | `/automations/{id}` | `Partial<AutomationScene>` | `AutomationScene` | Cập nhật trạng thái/metadata của automation. |
| `automationsApi.delete` | `DELETE` | `/automations/{id}` | — | `boolean` | Xóa một automation. |
| `automationsApi.exportRules` | `GET` | `/farms/{farmId}/rules?format=yaml` | — | `string` (dạng YAML) | Xuất các rule tự động hóa dưới dạng YAML. |
| `automationsApi.publishRules` | `POST` | `/farms/{farmId}/rules/publish` | — | `{ success: boolean; message?: string }` | Biên dịch và phát hành rules lên MQTT. |
| `automationsApi.getActivity` | `GET` | `/farms/{farmId}/automations/activity` | `?recent_window=5` (mặc định) | `AutomationActivityMap` | Lấy số liệu thống kê hoạt động hôm nay và trạng thái chạy gần đây. |
| `automationsApi.getFrequency` | `GET` | `/farms/{farmId}/automations/frequency` | `?bucket=hour\|day&window=24` | `Record<automation_id, Array<{ bucket_start, count }>>` | Lấy dữ liệu tần suất chạy để vẽ biểu đồ mini-chart. |
| `automationsApi.getExecutions` | `GET` | `/automations/{automationId}/executions/detailed` | `?limit=20` (mặc định) | `ExecutionHistoryRow[]` | Lấy lịch sử chạy chi tiết của một automation cụ thể. |
| `automationsApi.getFleetFrequency` | `GET` | `/fleet/automations/frequency` | `?bucket=hour\|day&window=24` | `FleetFrequencyResponse` | Lấy tần suất kích hoạt automation của toàn bộ fleet farm (hệ thống giám sát tổng). |

---

### I. Quản lý Thông báo & Kênh liên lạc (`notificationsApi`)

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `notificationsApi.getChannels` | `GET` | `/notifications/channels?scope=&farm_id=` | — | `NotificationChannel[]` | Lấy danh sách kênh thông báo (Discord webhook + bộ lọc). **Một farm có thể có nhiều channel** — render cả danh sách, không lấy `[0]`. |
| `notificationsApi.getEventTypes` | `GET` | `/notifications/event-types?scope=` | — | `{ [scope]: NotificationEventType[] }` | Catalog loại sự kiện của scope; dùng cho checkbox `event_types` và để tính cảnh báo routing. |
| `notificationsApi.createChannel` | `POST` | `/notifications/channels` | `Omit<NotificationChannel, 'id'>` | `NotificationChannel` | Tạo mới kênh thông báo Discord. Farm đã có channel vẫn tạo thêm được (không còn 409). `code` unique toàn hệ thống: trùng thì BE trả **500** → kiểm tra ở client trước. |
| `notificationsApi.updateChannel` | `PATCH` | `/notifications/channels/{channel_id}` | `Partial<NotificationChannel>` | `NotificationChannel` | Bỏ key = giữ nguyên; `event_types: null` = đổi sang "tất cả loại". `scope`/`farm_id` không được validate (farm_id sai → 500) nên UI khoá và không gửi hai field này. 404 nếu channel đã bị xoá. |
| `notificationsApi.deleteChannel` | `DELETE` | `/notifications/channels/{channel_id}` | — | `boolean` | Xóa kênh thông báo khỏi hệ thống. Log cũ giữ lại với `channel_id = null`. |
| `notificationsApi.testChannel` | `POST` | `/notifications/channels/{channel_id}/test` | — | `{ success: boolean; message?: string }` | Gửi tin nhắn test để kiểm tra webhook/role Discord. Webhook lỗi → **502** `Delivery failed: <lý do>`. |
| `notificationsApi.getLogs` | `GET` | `/notifications/logs?scope=&farm_id=&type=&status=&limit=&offset=` | — | `NotificationLogPage` | **1 dòng cho mỗi channel nhận event** (event vào 2 channel → 2 dòng, lệch nhau tới ~10 s). `skipped` (không channel nào khớp) có `channel_id = null`. `limit` tối đa 200, chưa có filter `channel_id`. |
| `notificationsApi.getChannelMembers` | `GET` | `/notifications/channels/{channel_id}/members` | — | `any[]` | Lấy danh sách thành viên thuộc kênh thông báo. |
| `notificationsApi.addChannelMember` | `POST` | `/notifications/channels/{channel_id}/members` | `{"user_id": "<uuid>"}` | `any` | Gán người dùng vào nhận tin nhắn của kênh thông báo. |
| `notificationsApi.deleteChannelMember` | `DELETE` | `/notifications/channels/{channel_id}/members/{user_id}` | — | `boolean` | Gỡ người dùng khỏi kênh thông báo. |
| `notificationsApi.getTemplates` | `GET` | `/notifications/templates` | — | `NotificationTemplate[]` | Lấy danh sách toàn bộ mẫu tin nhắn thông báo. |
| `notificationsApi.createTemplate` | `POST` | `/notifications/templates` | `Omit<NotificationTemplate, 'id'>` | `NotificationTemplate` | Tạo mẫu thông báo mới (locale + type là unique). |
| `notificationsApi.updateTemplate` | `PATCH` | `/notifications/templates/{template_id}` | `Partial<NotificationTemplate>` | `NotificationTemplate` | Cập nhật thông tin mẫu thông báo. |
| `notificationsApi.deleteTemplate` | `DELETE` | `/notifications/templates/{template_id}` | — | `boolean` | Xóa mẫu thông báo khỏi hệ thống. |

---

### J. Giám sát Sức khỏe Hệ thống & Edge Gateway (`healthApi`)

> Tiêu thụ bởi trang **System Health** ([`src/pages/Health/SystemHealth.tsx`](file:///c:/Users/Andrew/Documents/Project/FarmUI-Admin/src/pages/Health/SystemHealth.tsx)). Phân biệt 2 nhóm: `/health` là **infra liveness** (Postgres/InfluxDB/MQTT của backend); `/admin/edge-health` là **health của edge gateway từng farm** (host CPU/RAM/disk + modbus, do FarmLink publish vào InfluxDB) — hai khái niệm khác hẳn nhau.

| Tên phương thức | HTTP | Endpoint | Request/Query | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `healthApi.getInfra` | `GET` | `/health` | — | `InfraHealthResponse` | Reachability Postgres/InfluxDB/MQTT. **Không cần auth**. `status: ok\|degraded` + chi tiết từng component. |
| `healthApi.getFleetEdgeHealth` | `GET` | `/admin/edge-health?period=` | `?period=24h` (mặc định) | `EdgeHealthFleetResponse` | Fleet overview: snapshot mới nhất mỗi farm. **Chỉ super_admin** (403 nếu không). `period` là Influx duration. Farm không có health trong window → không xuất hiện. |
| `healthApi.getFarmEdgeHistory` | `GET` | `/farms/{farm_id}/edge-health/history?period=&aggregate_every=` | `?period=24h&aggregate_every=5m` | `EdgeHealthHistoryResponse` | Time-series 1 farm (flat records). `aggregate_every` (vd `5m`) downsample numeric cho range dài (bỏ `modbus_connected`); bỏ trống = raw. |

**Ví dụ response:**

```jsonc
// GET /health
{ "status": "degraded",
  "components": {
    "postgres": {"ok": true,  "detail": ""},
    "influxdb": {"ok": false, "detail": "connection refused"},
    "mqtt":     {"ok": true,  "detail": ""}
  } }

// GET /admin/edge-health
{ "period": "24h",
  "farms": [
    { "farm_id": "2000...0001", "status": "online",
      "time": "2026-06-26T08:14:31+00:00",
      "metrics": { "cpu_usage_percent": 14.3, "ram_usage_percent": 45.1,
                   "disk_usage_percent": 73.2, "uptime_seconds": 7205,
                   "modbus_connected": true, "disk_free_gb": 249.57 } }
  ] }

// GET /farms/{farm_id}/edge-health/history → flat records
{ "farm": "naju_01", "period": "24h",
  "records": [ { "time": "...", "field": "cpu_usage_percent", "value": 14.3, "status": "online" } ] }
```

---

### K. Preset & Package Preset (`presetsApi`)

> Tiêu thụ bởi tab **Presets** ([`src/pages/Farms/components/PresetsPanel.tsx`](file:///c:/Users/Andrew/Documents/Project/FarmUI-Admin/src/pages/Farms/components/PresetsPanel.tsx)). Preset là automation có `is_preset=true`, do super_admin soạn trong 1 farm, nằm ở dải priority cao. Một **package** gồm 1 row *container* (`is_group=true`, không có condition tree) + N *rule con* (`preset_group_id` = id container). `GET /farms/{id}/presets` trả về danh sách **phẳng** chứa cả container và rule con — FE tự gom nhóm.

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `presetsApi.getByFarm` | `GET` | `/farms/{farmId}/presets` | — | `AutomationScene[]` | Danh sách phẳng: container (`is_group`) + rule con (`preset_group_id`) + preset đơn. |
| `presetsApi.getById` | `GET` | `/presets/{automationId}` | — | `AutomationDetail` | Tree đầy đủ (kèm cờ tunable) để hydrate editor. |
| `presetsApi.create` | `POST` | `/farms/{farmId}/presets` | `PresetFullPayload` | `AutomationDetail` | Dạng **single-rule** (không có `rules`) — giữ nguyên như trước, không breaking. |
| `presetsApi.createPackage` | `POST` | `/farms/{farmId}/presets` | `PresetPackagePayload` | `AutomationScene` (container) | Dạng **package**: phân biệt bằng khoá `rules`. Gửi kèm `condition_groups`/`actions` top-level → **422**. Mặc định `is_enabled=false` nếu không gửi tường minh. |
| `presetsApi.addRule` | `POST` | `/presets/{automationId}/rules` | 1 phần tử của `rules[]` | `AutomationScene` (rule mới) | Thêm rule vào package có sẵn. **422** nếu id không phải container, **404** nếu không phải preset. |
| `presetsApi.updateMeta` | `PUT` | `/presets/{automationId}` | `Partial<AutomationScene>` | `AutomationScene` | Metadata (container hoặc rule). Gửi `is_enabled=true` trên row có `exclusive_key` → các preset cùng key trong farm bị tắt trong cùng transaction. |
| `presetsApi.fullUpdate` | `PUT` | `/presets/{automationId}/full` | `PresetFullPayload` | `AutomationDetail` | Thay toàn bộ tree của **1 rule**. **422** nếu id là container (container không có tree). |
| `presetsApi.delete` | `DELETE` | `/presets/{automationId}` | — | `boolean` | Xoá container → **cascade** cả rule con + history. FE confirm 2 bước, hiển thị số rule sẽ mất. |
| `presetsApi.getAvailable` | `GET` | `/farms/{farmId}/presets/available` | — | `PresetAvailable[]` | View cho member: preset + ngưỡng được phép tinh chỉnh. |
| `presetsApi.setEnabled` | `PUT` | `/farms/{farmId}/presets/{automationId}/enabled` | `{ is_enabled }` | `{ success? }` | Bật/tắt (re-publish bundle). Cùng side-effect `exclusive_key` như `updateMeta`. |
| `presetsApi.tune` | `PUT` | `/farms/{farmId}/presets/{automationId}/tune` | `{ values: PresetTuneValue[] }` | `{ success? }` | Tinh chỉnh ngưỡng whitelist (validate toàn bộ trước khi ghi). Ngưỡng của package nằm trên rule con → gửi theo từng rule sở hữu. |
| `automationsApi.getExecutions` | `GET` | `/automations/{automationId}/executions/detailed` | `?limit=20` | `ExecutionHistoryRow[]` | **Lịch sử chạy của preset** — không có endpoint riêng, preset là automation nên dùng chung endpoint này. Container **không** tự chạy: nút *History* của package gọi song song theo từng rule con rồi FE trộn lại theo thời gian. Xem [`PresetHistoryModal.tsx`](file:///c:/Users/Andrew/Documents/Project/FarmUI-Admin/src/pages/Farms/components/PresetHistoryModal.tsx). |

**Lưu ý về `actions` trong lịch sử chạy:** `AutomationExecutionDetailResponse.actions[]` là row `actuator_commands` thô — chỉ có `device_id` / `register_id` (UUID), `value`, `status`, chứ **không** có tên device. FE muốn hiện tên phải tự resolve (`PresetHistoryModal` gọi `devicesApi.getByFarm` + `zonesApi.getByFarm` một lần, chỉ khi thực sự có action, rồi dùng [`buildDeviceLabels`](file:///c:/Users/Andrew/Documents/Project/FarmUI-Admin/src/utils/deviceLabel.ts)); device đã bị xoá thì fallback về 8 ký tự đầu của id. Type `ExecutionHistoryRow` cũng khai báo `actuator_writes?` (dạng đã resolve sẵn) và ưu tiên nó nếu backend trả về.

**Body dạng package:**

```jsonc
// POST /farms/{farm_id}/presets
{ "name": "Bộ rule mùa Đông (R1)",
  "display_names": { "vi": "Bộ Đông", "ko": "겨울 세트" },
  "description": "Sưởi + màn nhiệt cho vụ đông",
  "exclusive_key": "season",          // ≤50 ký tự, CHỈ set được lúc tạo
  "is_enabled": false,                // mặc định TẮT — member tự bật từ Dashboard
  "rules": [                          // mỗi phần tử = body của PUT /automations/{id}/full
    { "name": "R1-01 Heating ON (temp ≤ 2)",
      "evaluation_mode": "edge", "priority": 10000,
      "condition_groups": [ { "logical_op": "AND", "display_order": 0, "conditions": [ /* … */ ] } ],
      "actions": [ { "action_type": "set_register_value", "target_device_id": "…", "value": 1, "execution_order": 0 } ] }
  ] }
```

---

### L. Virtual Sensor & Giá trị cảm biến trực tiếp (`virtualSensorsApi`, `sensorsApi`)

> Virtual sensor = phép gộp **MIN / AVG / MAX** trên N register, phạm vi 1 farm. Condition trỏ tới nó bằng `virtual_sensor_id` **thay cho** `register_id`. Trong rule editor đây chỉ là checkbox **Aggregate** trên card *Sensor reading* — FE tự tạo/tái dùng virtual sensor khi lưu, người dùng không phải học khái niệm mới. Tab **Virtual sensors** ([`VirtualSensorsPanel.tsx`](file:///c:/Users/Andrew/Documents/Project/FarmUI-Admin/src/pages/Farms/components/VirtualSensorsPanel.tsx)) dùng để đổi tên / ngừng dùng / xoá.

| Tên phương thức | HTTP | Endpoint | Request Body | Response Type | Ghi chú |
| :--- | :--- | :--- | :--- | :--- | :--- |
| `virtualSensorsApi.getByFarm` | `GET` | `/farms/{farmId}/virtual-sensors` | — | `VirtualSensor[]` | Cần để hydrate condition dạng aggregate (tree chỉ lưu id). FE degrade thành "aggregate read-only" nếu lỗi. |
| `virtualSensorsApi.getById` | `GET` | `/virtual-sensors/{id}` | — | `VirtualSensor` | Chi tiết 1 virtual sensor. |
| `virtualSensorsApi.create` | `POST` | `/farms/{farmId}/virtual-sensors` | `VirtualSensorCreate` | `VirtualSensor` | `code`: `^[a-z][a-z0-9_]*$`, ≤100, **chung namespace với `device.code`** trong farm. `source_register_ids` ≥1, mỗi register phải thuộc farm này, `role="value"`, thiết bị là sensor và đang active — sai thì **422** liệt kê đủ. |
| `virtualSensorsApi.update` | `PUT` | `/virtual-sensors/{id}` | `VirtualSensorUpdate` | `VirtualSensor` | Partial; `code` **bất biến**. `source_register_ids` gửi lên là thay cả bộ. **409** khi `is_active=false` mà còn condition dùng (`detail.automations`). BE tự re-compile + republish. |
| `virtualSensorsApi.delete` | `DELETE` | `/virtual-sensors/{id}` | — | `boolean` | **409** cùng format nếu còn được tham chiếu; xoá được thì tự republish. |
| `registersApi.delete` | `DELETE` | `/registers/{registerId}` | — | `boolean` | **Hành vi mới:** 409 nếu register đang là nguồn của virtual sensor → `detail.virtual_sensors: [{ id, code }]`. FE hiển thị danh sách và hướng dẫn gỡ trước. |
| `sensorsApi.getSlaveSensors` | `GET` | `/farms/{farmId}/slaves/{slaveId}/sensors` | — | `SlaveSensorReading[]` | Giá trị hiện tại theo `device` (= `device.code`) của 1 modbus unit. Dùng cho helper preview trong rule editor. |
| `sensorsApi.getLiveByDeviceCode` | — | (gộp nhiều `slaveId`) | — | `Record<device_code, SlaveSensorReading>` | Helper client-side: unit nào lỗi thì bỏ qua, không làm fail cả batch. |

```jsonc
// POST /farms/{farm_id}/virtual-sensors
{ "code": "vs_internal_temp_min", "name": "Nhiệt độ trong nhà (min)",
  "display_names": { "vi": "Nhiệt trong nhà min" },
  "agg": "min", "unit": "°C",
  "source_register_ids": ["<register-uuid-1>", "<register-uuid-2>"] }

// 409 khi xoá / deactivate virtual sensor còn được dùng
{ "detail": { "message": "…", "automations": [ { "id": "…", "name": "R1-01 Heating ON" } ] } }

// 409 khi xoá register đang nuôi virtual sensor
{ "detail": { "message": "…", "virtual_sensors": [ { "id": "…", "code": "vs_internal_temp_min" } ] } }
```

**Điều kiện dạng aggregate trong tree:** gửi `virtual_sensor_id` và **không** gửi `register_id`.

```jsonc
{ "condition_type": "register_value",
  "virtual_sensor_id": "<vs-uuid>",
  "params": { "operator": "<=", "value": 2.0 },
  "is_tunable": true, "tunable_min": 0, "tunable_max": 6,
  "display_order": 0 }
```

---

## 3. Cấu trúc Dữ liệu Chi tiết (Request/Response Models)

Được định nghĩa chi tiết tại [`src/types.ts`](file:///c:/Users/Andrew/Documents/Project/FarmUI-Admin/src/types.ts).

### Farm
```typescript
export interface Farm {
    id: string; // uuid
    code: string;
    name: string;
    location: string;
    timezone: string;
    default_language: string;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}
```

### Zone (Phân khu)
```typescript
export interface Zone {
    id: string; // uuid
    farm_id: string; // uuid
    code: string;
    name: string;
    display_names?: Record<string, string> | null;
    description: string;
    default_unit_id: number;
    display_order: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}
```

### Device (Thiết bị)
```typescript
export type DeviceKind = 'sensor' | 'actuator' | 'system';
export type DeviceType = 'switch' | 'open_close' | 'sensor_group' | 'control_mode';

export interface Device {
    id: string; // uuid
    farm_id: string; // uuid
    zone_id?: string | null; // uuid
    code: string;
    name: string;
    display_names?: Record<string, string> | null;
    description: string;
    device_kind: DeviceKind;
    device_type: DeviceType;
    unit_id: number;
    display_order: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}
```

### Register (Thanh ghi điều khiển/cảm biến)
```typescript
export type RegisterDataType = 'FLOAT' | 'UNSIGNED_INT' | 'INT' | 'BOOL';
export type RegisterRole = 'value' | 'status' | 'command' | 'set_point' | 'open_degree';

export interface Register {
    id: string; // uuid
    device_id: string; // uuid
    code: string;
    display_names?: Record<string, string> | null;
    description: string;
    address: number;
    bit_start: number;
    bit_end: number;
    unit: string;
    writable: boolean;
    data_type: RegisterDataType;
    role: RegisterRole;
    scale_factor: number;
    is_signed: boolean;
    min_value: number;
    max_value: number;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}
```

### User Responses & Payloads
```typescript
export interface UserResponse {
    id: string;
    email: string;
    username: string;
    global_role: string;
    preferred_language: string;
    is_active: boolean;
}

export interface UserCreate {
    email: string;
    username: string;
    password?: string;
    global_role: 'user' | 'super_admin';
    preferred_language: string;
    is_active?: boolean;
}

export interface MyFarmResponse {
    id: string;
    code: string;
    name: string;
    location: string | null;
    timezone: string;
    is_active: boolean;
    role: 'admin' | 'operator' | 'viewer' | null;
}
```

### Farm-User Mapping
```typescript
export interface FarmUserCreate {
    farm_id: string;
    user_id: string;
    role: 'admin' | 'operator' | 'viewer';
}

export interface FarmUserResponse {
    id: string;
    farm_id: string;
    user_id: string;
    role: string;
    created_at: string;
}

export interface FarmUserDetail {
    id: string; // farm_user_id
    farm_id: string;
    user_id: string;
    role: 'admin' | 'operator' | 'viewer';
    username?: string | null;
    email?: string;
}
```

### Clone Farm
```typescript
export interface FarmCloneRequest {
    target_farm_id: string;
}

export interface FarmCloneResponse {
    source_farm_id: string;
    target_farm_id: string;
    zones: number;
    devices: number;
    registers: number;
    automations: number;
}
```

### Automations & Execution History
```typescript
export interface AutomationScene {
    id: string;
    farm_id: string;
    name: string;
    priority: string; // ví dụ: "P1", "P5"
    is_enabled: boolean;
    description?: string;
    created_at?: string;
    updated_at?: string;
}

export interface AutomationActivity {
    count_today: number;
    recent_failed: number;
    last_execution: {
        occurred_at: string;
        triggered_at: string;
        status: string;
        error_message: string | null;
    } | null;
}

export type AutomationActivityMap = Record<string, AutomationActivity>;

export interface ActuatorWrite {
    device_name: string;
    register_code: string;
    value: number | boolean | string;
    status: 'pending' | 'sent' | 'failed' | string;
    error_message?: string | null;
}

// Row actuator_commands thô mà 1 lần chạy sinh ra (field `actions` của
// GET /automations/{id}/executions/detailed): chỉ có id, không có tên device.
export interface ActuatorCommand {
    id: string;
    device_id: string;
    register_id: string;
    value: number;
    status: 'pending' | 'sent' | 'failed' | string;
    error_message?: string | null;
    requested_at?: string;
    executed_at?: string | null;
}

export interface ExecutionHistoryRow {
    id: string;
    automation_id: string;
    triggered_at: string;
    status: 'success' | 'failed' | 'partial';
    error_message?: string | null;
    actions?: ActuatorCommand[];        // dạng backend trả về hiện tại
    actuator_writes?: ActuatorWrite[];  // dạng đã resolve sẵn tên device
    trigger_source?: 'schedule' | 'sensor' | 'manual' | string;
    trigger_snapshot?: Record<string, any> | null;
    occurred_at?: string;
    completed_at?: string;
}

export interface FleetFrequencyFarm {
    farm_id: string;
    farm_code: string;
    farm_name: string;
    counts: number[];
    total: number;
}

export interface FleetFrequencyResponse {
    bucket: string;
    window: number;
    bucket_starts: string[];
    farms: FleetFrequencyFarm[];
}
```

### NotificationChannel
Routing: một event của farm đi tới **mọi channel active của farm đó có `event_types` khớp** — mỗi channel 1 tin Discord + 1 dòng log. BE cho phép các channel trùng loại; UI cảnh báo (không chặn) khi một loại vào ≥ 2 channel active hoặc không vào channel nào (xem `src/utils/notificationRouting.ts`).
```typescript
export interface NotificationChannel {
    id: string; // uuid
    code: string; // unique toàn hệ thống, tối đa 100 ký tự
    name: string;
    webhook_url: string;
    mention_role_id?: string | null; // mọi tin vào channel đều @mention role này
    scope: 'system' | 'farm'; // khoá sau khi tạo
    farm_id?: string | null; // bắt buộc với scope farm, không có với system; khoá sau khi tạo
    language?: string | null; // null → farm.default_language → en
    severities?: string[] | null;
    event_types?: string[] | null; // null = tất cả (kể cả loại thêm sau), [] = không nhận gì
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}

export interface NotificationEventType { value: string; label: string; }
```

### NotificationLog
```typescript
export interface NotificationLog {
    id: string;
    channel_id?: string | null; // null = skipped, hoặc channel đã bị xoá
    type: string;
    severity: string;
    scope: 'system' | 'farm';
    farm_id?: string | null;
    title: string | null; // theo ngôn ngữ của từng channel
    body: string | null;
    status: 'pending' | 'sent' | 'failed' | 'skipped' | string; // tính theo từng channel
    error_message?: string | null;
    context?: Record<string, unknown> | null;
    created_at: string;
    delivered_at?: string | null;
}

export interface NotificationLogPage { items: NotificationLog[]; total: number; limit: number; offset: number; }
```

### NotificationChannelMember
```typescript
export interface NotificationChannelMember {
    id?: string;
    channel_id: string;
    user_id: string;
    created_at?: string;
}
```

### NotificationTemplate
```typescript
export interface NotificationTemplate {
    id: string; // uuid
    type: string; // event type
    locale: string; // language code e.g. vi, en, ko
    name: string;
    title_template: string;
    body_template: string;
    is_active: boolean;
    created_at?: string;
    updated_at?: string;
}
```

### Health & Edge Health
```typescript
// GET /health — infra liveness (không cần auth)
export interface HealthComponent {
    ok: boolean;
    detail: string;
}

export interface InfraHealthResponse {
    status: 'ok' | 'degraded' | string;
    components: Record<string, HealthComponent>; // keyed by postgres / influxdb / mqtt
}

// Snapshot host + modbus do edge gateway (FarmLink) publish
export interface EdgeHealthMetrics {
    cpu_usage_percent: number;
    ram_usage_percent: number;
    disk_usage_percent: number;
    uptime_seconds: number;
    modbus_connected: boolean;
    disk_free_gb: number;
}

// GET /admin/edge-health — 1 entry mỗi farm (snapshot mới nhất trong window)
export interface EdgeHealthFarm {
    farm_id: string;
    status: 'online' | 'offline' | string;
    time: string; // ISO timestamp của snapshot
    metrics: EdgeHealthMetrics;
}

export interface EdgeHealthFleetResponse {
    period: string;
    farms: EdgeHealthFarm[];
}

// GET /farms/{farm_id}/edge-health/history — flat records (1 record = 1 field tại 1 thời điểm)
export interface EdgeHealthHistoryRecord {
    time: string; // ISO timestamp
    field: string; // cpu_usage_percent | ram_usage_percent | disk_usage_percent | uptime_seconds | disk_free_gb | modbus_connected
    value: number;
    status: string; // online | offline
}

export interface EdgeHealthHistoryResponse {
    farm: string; // farm code (vd "naju_01")
    period: string;
    records: EdgeHealthHistoryRecord[];
}
```

