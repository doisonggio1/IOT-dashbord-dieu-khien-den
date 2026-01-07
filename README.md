Hệ Thống IoT Nhà Thông Minh (ESP32 + Node.js + MQTT)

Dự án IoT Nhà Thông Minh sử dụng ESP32, MQTT và Node.js nhằm thu thập dữ liệu cảm biến, điều khiển thiết bị và quản lý dữ liệu theo thời gian thực.

Phù hợp cho học tập, đồ án, nghiên cứu và làm nền tảng mở rộng hệ thống IoT thực tế.

📌 Giới thiệu

Dự án mô phỏng toàn bộ luồng hoạt động của một hệ thống IoT hoàn chỉnh:

ESP32 đọc dữ liệu cảm biến và gửi qua MQTT

Server Node.js lắng nghe dữ liệu từ MQTT

Dữ liệu được xử lý, lưu trữ và cung cấp qua API REST

Ghi nhận lịch sử hành động và giá trị cảm biến mới nhất

Kiến trúc đơn giản – rõ ràng – dễ mở rộng, rất phù hợp để học và phát triển thêm.

✨ Chức năng chính

📡 Giao tiếp thời gian thực qua MQTT

🔁 Gửi / nhận dữ liệu hai chiều giữa ESP32 và Server

📊 Thu thập & quản lý dữ liệu cảm biến

🧠 Chỉ lưu giá trị mới nhất của mỗi cảm biến (tối ưu bộ nhớ)

🧾 Ghi lại lịch sử điều khiển thiết bị

🧩 Backend chia module rõ ràng

🚨 Xử lý lỗi tập trung

🧰 Công nghệ sử dụng
Phần cứng

ESP32

Cảm biến (DHT, LDR… có thể mở rộng)

Backend

Node.js

Express.js

MQTT

Kiến trúc REST API

Khác

JavaScript (ES6+)

Arduino IDE

🗂 Cấu trúc thư mục
.
├── esp32/
│   └── iot_esp32/
│       └── iot_esp32.ino        # Code cho ESP32
│
├── mqtt.js                      # Kết nối & xử lý MQTT
│
├── controllers/
│   ├── actionController.js      # Xử lý điều khiển thiết bị
│   └── dataController.js        # Xử lý dữ liệu cảm biến
│
├── routes/
│   ├── data.js                  # API dữ liệu
│   └── table.js                 # API bảng dữ liệu
│
├── middlewares/
│   └── error.js                 # Middleware xử lý lỗi
│
├── utils/
│   ├── keepLatest.js            # Giữ dữ liệu mới nhất
│   └── time.js                  # Xử lý thời gian
│
└── README.md

🚀 Nguyên lý hoạt động

1️⃣ ESP32 đọc dữ liệu cảm biến
2️⃣ ESP32 gửi dữ liệu lên MQTT Broker
3️⃣ Server Node.js nhận dữ liệu từ MQTT
4️⃣ Xử lý & lưu dữ liệu
5️⃣ Cung cấp dữ liệu qua API REST

Luồng rõ ràng, dễ debug – dễ mở rộng, không đánh đố người đọc.

⚙️ Cài đặt & chạy chương trình
1️⃣ Backend
npm install
node index.js


Đảm bảo MQTT Broker đang chạy và được cấu hình đúng trong file mqtt.js.

2️⃣ ESP32

Mở file iot_esp32.ino bằng Arduino IDE

Cấu hình:

WiFi

Địa chỉ MQTT Broker

Nạp code vào ESP32

📡 Ví dụ API
GET /api/data


➡️ Trả về dữ liệu cảm biến mới nhất

POST /api/action


➡️ Gửi lệnh điều khiển thiết bị

🔮 Hướng phát triển

🔐 Thêm xác thực người dùng

📊 Dashboard web (React / Vue)

🗄 Kết nối cơ sở dữ liệu (MySQL / MongoDB)

📱 Ứng dụng mobile

☁ Triển khai cloud

🎯 Ứng dụng

Hệ thống nhà thông minh

Đồ án sinh viên IoT

Học & nghiên cứu MQTT
