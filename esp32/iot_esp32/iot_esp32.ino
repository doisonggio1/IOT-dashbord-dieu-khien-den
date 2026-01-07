#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <PubSubClient.h>
#include <Preferences.h>
#include <esp_system.h>
#include "DHT.h"

// ===== WIFI =====
const char* WIFI_SSID  = "Lol";
const char* WIFI_PASS  = "00000000";

// ===== HiveMQ CLOUD (TLS) =====
const char* MQTT_HOST  = "95bcfb01a7f14d068d8474400b1946bc.s1.eu.hivemq.cloud";
const uint16_t MQTT_PORT = 8883;
const char* MQTT_USER  = "thien136";
const char* MQTT_PASSW = "Thien136";

// ===== TOPIC =====
const char* TOPIC_SUB      = "esp32/devices";   // nhận lệnh (led, getdata, interval:...)
const char* TOPIC_PUB      = "esp32/ack";       // ack / trả lời lệnh
const char* TOPIC_DATA     = "esp32/data";      // telemetry cảm biến
const char* TOPIC_STATUS   = "esp32/status";    // trạng thái online/offline (LWT)
const char* TOPIC_HEARTBEAT= "esp32/heartbeat"; // nhịp tim định kỳ

// ===== LED pins =====
// 3 LED đầu: chỉ điều khiển qua MQTT
const int LED_PINS[] = {5, 18, 19};
const int LED_COUNT  = sizeof(LED_PINS)/sizeof(LED_PINS[0]);

// LED cảnh báo thứ 4 (Dust+CO2 vượt ngưỡng)
const int WARNING_LED_PIN = 23;
const unsigned long WARNING_BLINK_INTERVAL_MS = 350;

// ===== CẢM BIẾN =====
#define DHTPIN 4
#define DHTTYPE DHT11
DHT dht(DHTPIN, DHTTYPE);

const int LIGHT_PIN = 34; // ADC input (GPIO34) - chỉ input (dùng để randomSeed cho vui)

// ===== NGƯỠNG CẢNH BÁO (50%) =====
const uint8_t DUST_THRESHOLD = 50; // theo đề: 0..100
const uint8_t CO2_THRESHOLD  = 50; // theo đề: 0..100

// ===== PUBLISH interval =====
unsigned long publishIntervalMs = 5000; // sẽ được khôi phục từ NVS nếu đã lưu
unsigned long lastPublish = 0;
unsigned long lastHeartbeat = 0;
const unsigned long heartbeatIntervalMs = 2000; // 2s

// ===== NVS (Preferences) =====
Preferences prefs;
const char* NVS_NS = "iot";
const char* KEY_INTERVAL = "interval";

// WiFi/MQTT
WiFiClientSecure secureClient;
PubSubClient client(secureClient);

// ----------------- NVS helpers -----------------
String keyForLed(int pin) {
  return String("led") + String(pin); // ví dụ "led5"
}

void saveLedStateToNvs(int pin, bool on) {
  String k = keyForLed(pin);
  prefs.putBool(k.c_str(), on);
}

bool loadLedStateFromNvs(int pin, bool defaultVal=false) {
  String k = keyForLed(pin);
  return prefs.getBool(k.c_str(), defaultVal);
}

void saveIntervalToNvs(unsigned long ms) {
  prefs.putULong(KEY_INTERVAL, ms);
}

unsigned long loadIntervalFromNvs(unsigned long defaultVal=5000) {
  return prefs.getULong(KEY_INTERVAL, defaultVal);
}

// ----------- Hàm tiện ích LED (3 LED đầu) -------------
void applyLed(int pin, bool on) {
  digitalWrite(pin, on ? HIGH : LOW);
}

void setAll(bool on){
  for(int i=0;i<LED_COUNT;i++){
    applyLed(LED_PINS[i], on);
    saveLedStateToNvs(LED_PINS[i], on);
  }
}

bool setOne(int pin,bool on){
  for(int i=0;i<LED_COUNT;i++){
    if(LED_PINS[i]==pin){
      applyLed(pin,on);
      saveLedStateToNvs(pin, on);
      return true;
    }
  }
  return false;
}

// ====== TRẠNG THÁI CẢNH BÁO =====
bool warningActive = false;
bool warningLedState = false;
unsigned long lastWarningBlinkToggle = 0;

// ----------- Đọc ánh sáng (cho randomSeed + demo) -------------
int readLightRaw(int samples = 6){
  long sum = 0;
  for(int i=0;i<samples;i++){
    sum += analogRead(LIGHT_PIN);
    delay(5);
  }
  int raw = (int)(sum / samples); // 12-bit ADC => 0..4095
  return raw;
}

// ---- GIẢ LẬP DUST, CO2 & RAIN ----
// Dust/CO2/Rain đều 0..100 (đơn vị % giả lập hoặc mm/h quy đổi 0..100)
uint8_t simulateDust() { return (uint8_t)random(0, 101); }
uint8_t simulateCo2()  { return (uint8_t)random(0, 101); }
uint8_t simulateRain() { return (uint8_t)random(0, 101); }

void setWarningState(bool active){
  if (warningActive == active) return;
  warningActive = active;
  if (warningActive){
    warningLedState = true;
    digitalWrite(WARNING_LED_PIN, HIGH);
    lastWarningBlinkToggle = millis();
  } else {
    warningLedState = false;
    digitalWrite(WARNING_LED_PIN, LOW);
  }
}

void stepWarningBlink(unsigned long now){
  if (!warningActive) return;
  if (now - lastWarningBlinkToggle >= WARNING_BLINK_INTERVAL_MS){
    lastWarningBlinkToggle = now;
    warningLedState = !warningLedState;
    digitalWrite(WARNING_LED_PIN, warningLedState ? HIGH : LOW);
  }
}

// ----------- Publish dữ liệu cảm biến -------------
// JSON gửi backend: temperature, humidity, light
void publishSensorData(){
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  if (isnan(t) || isnan(h)){
    Serial.println("Lỗi đọc DHT - bỏ qua publish");
    return;
  }

  int lightRaw = readLightRaw();

  // ===== GIẢ LẬP DUST, CO2 & RAIN =====
  uint8_t dust = simulateDust();   // 0..100
  uint8_t co2  = simulateCo2();    // 0..100
  uint8_t rain = simulateRain();   // 0..100

  bool warning = (dust > DUST_THRESHOLD) && (co2 > CO2_THRESHOLD);
  setWarningState(warning);
  Serial.printf("%s: dust=%u, co2=%u -> LED ngoài %s\n",
                warning ? "CẢNH BÁO" : "AN TOÀN",
                dust, co2, warning ? "NHẤP NHÁY" : "TẮT");
  Serial.printf("Rain sensor (fake) = %u mm/h\n", rain);

  // ===== PUBLISH JSON CHO BACKEND =====
  char payload[200];
  snprintf(payload, sizeof(payload),
           "{\"temperature\":%.1f,\"humidity\":%.1f,\"light\":%d,\"dust\":%u,\"co2\":%u,\"rain\":%u,\"warning\":%s}",
           t, h, lightRaw, dust, co2, rain, warning ? "true" : "false");

  bool ok = client.publish(TOPIC_DATA, payload);
  client.publish(TOPIC_STATUS, "online", true);

  Serial.printf("[MQTT ->] %s %s (published=%d)\n",
                TOPIC_DATA, payload, ok ? 1 : 0);
}


// ----------- Xử lý message nhận được từ broker -------------
void onMessage(char* topic, byte* payload, unsigned int len){
  String msg; msg.reserve(len); 
  for(unsigned int i=0;i<len;i++) msg+=(char)payload[i];
  msg.trim();
  Serial.printf("[MQTT <-] %s | %s\n", topic, msg.c_str());

  // Điều khiển 3 LED đầu qua MQTT (LED 23 chỉ theo dust/co2, không theo lệnh)
  if (msg == "hello"){
    client.publish(TOPIC_PUB,"hello from ESP32"); 
    return; 
  }

  if (msg == "led:on"){
    setAll(true); 
    client.publish(TOPIC_PUB,"ALL=ON"); 
    return; 
  }

  if (msg == "led:off"){
    setAll(false); 
    client.publish(TOPIC_PUB,"ALL=OFF"); 
    return; 
  }

  if (msg.startsWith("led:")){
    int p1 = msg.indexOf(':',4);
    if (p1>0){
      int pin = msg.substring(4,p1).toInt();
      String act = msg.substring(p1+1);
      bool ok = (act=="on") ? setOne(pin,true) : (act=="off") ? setOne(pin,false) : false;
      char buf[64];
      if (ok) snprintf(buf, sizeof(buf), "PIN%d=%s", pin, act.c_str());
      else snprintf(buf, sizeof(buf), "ERR:pin_not_in_[5,18,19]");
      client.publish(TOPIC_PUB, buf);
      return;
    }
  }

  // LỆNH: lấy dữ liệu ngay khi cần
  if (msg == "getdata"){
    publishSensorData();
    return;
  }

  // LỆNH: set interval publish (ms), ví dụ "interval:10000"
  if (msg.startsWith("interval:")){
    int v = msg.substring(9).toInt();
    if (v < 1000) v = 1000;
    publishIntervalMs = (unsigned long)v;
    saveIntervalToNvs(publishIntervalMs);
    char buf[64];
    snprintf(buf, sizeof(buf), "INTERVAL=%lu", publishIntervalMs);
    client.publish(TOPIC_PUB, buf);
    Serial.printf("Publish interval set to %lu ms\n", publishIntervalMs);
    return;
  }

  client.publish(TOPIC_PUB, "ERR:unknown_command");
}

// ----------- Kết nối WiFi -------------
void connectWiFi(){
  Serial.printf("WiFi -> %s\n", WIFI_SSID);
  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_SSID, WIFI_PASS);
  uint32_t t0 = millis();
  while (WiFi.status()!=WL_CONNECTED){
    delay(500); Serial.print(".");
    if (millis()-t0>20000){ 
      Serial.println("\nWiFi timeout, reboot"); 
      ESP.restart(); 
    }
  }
  Serial.printf("\nWiFi OK, IP: %s\n", WiFi.localIP().toString().c_str());
}

// ----------- Kết nối MQTT (TLS) -------------
void connectMQTT(){
  secureClient.setInsecure(); // demo/lab. Thay bằng CA thật nếu có.
  client.setServer(MQTT_HOST, MQTT_PORT);
  client.setCallback(onMessage);
  String cid = "esp32-" + String((uint32_t)ESP.getEfuseMac(), HEX);

  while(!client.connected()){
    Serial.printf("MQTT -> %s:%u ...\n", MQTT_HOST, MQTT_PORT);
    client.setKeepAlive(5);
    client.setSocketTimeout(2);
    if (client.connect(cid.c_str(), MQTT_USER, MQTT_PASSW, TOPIC_STATUS, 1, true, "offline")){
      Serial.println("MQTT connected");
      client.subscribe(TOPIC_SUB);
      client.subscribe("hello");
      client.publish(TOPIC_PUB, "ESP32 online");
      client.publish(TOPIC_STATUS, "online", true);
    } else {
      Serial.printf("Fail rc=%d, retry 2s\n", client.state());
      delay(2000);
    }
  }
}

void restoreLedStatesFromNvs() {
  for (int i = 0; i < LED_COUNT; i++) {
    int pin = LED_PINS[i];
    bool on = loadLedStateFromNvs(pin, false);
    applyLed(pin, on);
    Serial.printf("Restore LED %d -> %s\n", pin, on ? "ON" : "OFF");
  }
  // LED cảnh báo mặc định tắt
  digitalWrite(WARNING_LED_PIN, LOW);
}

void setup(){
  Serial.begin(115200);
  delay(200);

  prefs.begin(NVS_NS, false);

  dht.begin();

  #if defined(ARDUINO_ARCH_ESP32)
    analogSetPinAttenuation(LIGHT_PIN, ADC_11db);
  #endif

  // 3 LED đầu
  for(int i=0;i<LED_COUNT;i++){
    pinMode(LED_PINS[i],OUTPUT);
  }

  // LED cảnh báo
  pinMode(WARNING_LED_PIN, OUTPUT);
  digitalWrite(WARNING_LED_PIN, LOW);

  // seed random cho dust/co2
  randomSeed(esp_random());

  publishIntervalMs = loadIntervalFromNvs(5000);
  restoreLedStatesFromNvs();

  connectWiFi();
  connectMQTT();

  lastPublish = millis();
  lastHeartbeat = millis();
}

void loop(){
  if (!client.connected()) connectMQTT();
  client.loop();

  unsigned long now = millis();

  if (now - lastPublish >= publishIntervalMs){
    lastPublish = now;
    publishSensorData();
  }

  if (now - lastHeartbeat >= heartbeatIntervalMs){
    lastHeartbeat = now;
    client.publish(TOPIC_HEARTBEAT, "1", false);
  }
  stepWarningBlink(now);
}
