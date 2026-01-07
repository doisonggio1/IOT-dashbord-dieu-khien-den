document.addEventListener('DOMContentLoaded', () => {
  // ===== CẤU HÌNH API & MQTT =====
  // Lấy API từ query string (?api=...) trong URL
  const API_QS = (new URLSearchParams(location.search).get('api')) || '';
  // Key để lưu địa chỉ API trong localStorage
  const API_LS_KEY = 'api_base';
  
  // Hàm lấy địa chỉ API base 
  function getApiBase(){
    return API_QS || localStorage.getItem(API_LS_KEY) || 'http://localhost:3000';
  }
  
  // Hàm lưu địa chỉ API vào localStorage
  function setApiBase(v){
    if (typeof v === 'string') localStorage.setItem(API_LS_KEY, v.trim());
  }
  // Cấu hình kết nối MQTT broker (HiveMQ Cloud)
  const MQTT_URL  = "wss://95bcfb01a7f14d068d8474400b1946bc.s1.eu.hivemq.cloud:8884/mqtt";
  const MQTT_USER = "thien136";
  const MQTT_PASS = "Thien136";
  
  // Định nghĩa các topic MQTT
  const TOPIC_CMD = "esp32/devices"; // Topic để gửi lệnh điều khiển: led:<pin>:on/off
  const TOPIC_DATA= "esp32/data";    // Topic nhận dữ liệu cảm biến dạng JSON {temp,humi,light_pct,...}
  const TOPIC_ACK = "esp32/ack";     // Topic nhận phản hồi từ ESP32 sau khi thực hiện lệnh
  const TOPIC_STATUS = "esp32/status"; // Topic theo dõi trạng thái ESP32 online/offline (Last Will Testament)
  const TOPIC_HEART = "esp32/heartbeat"; // Topic nhận heartbeat định kỳ từ ESP32

  // Hàm rút gọn để lấy element DOM
  const $ = s => document.querySelector(s);
  
  // Ánh xạ tên thiết bị với GPIO pin trên ESP32
  const PIN = { den1:5, den2:18, den3:19 };
  
  // Ánh xạ tên thiết bị với tên trong database server
  const SERVER_DEVICE = { den1: 'LED', den2: 'FAN', den3: 'AIR_CONDITIONER' };
  
  // Múi giờ server
  const SERVER_TZ = 'Asia/Ho_Chi_Minh';
  
  // Khoảng thời gian làm mới dữ liệu từ API (5 giây)
  const REFRESH_INTERVAL_MS = 5000;
  
  // Thời gian chờ phản hồi ACK từ thiết bị (4 giây)
  const ACTION_TIMEOUT_MS = 4000;
  
  // Cờ để bật/tắt kiểm tra kết nối theo MQTT broker
  const DISABLE_CONNECTION_CHECK = false;
  
  // Ngưỡng cảnh báo cho các cảm biến (đơn vị %)
  const DUST_ALERT_THRESHOLD = 50;  // Ngưỡng bụi
  const CO2_ALERT_THRESHOLD = 50;   // Ngưỡng CO2
  const RAIN_ALERT_THRESHOLD = 50;  // Ngưỡng mưa

  // ===== KHỞI TẠO CÁC BIỂU ĐỒ (CHARTS) =====
  
  // Biểu đồ chính: Nhiệt độ, Độ ẩm, Ánh sáng
  const labels=[], dT=[], dH=[], dL=[]; // Mảng chứa nhãn thời gian và dữ liệu
  const chart = new Chart(document.getElementById('lineChart'),{
    type:'line', // Loại biểu đồ: đường
    data:{labels,datasets:[
      {label:'Nhiệt độ (℃)',data:dT,tension:.35,borderWidth:2},     // Dataset nhiệt độ
      {label:'Độ ẩm (%)',  data:dH,tension:.35,borderWidth:2},      // Dataset độ ẩm
      {label:'Ánh sáng (%)',data:dL,tension:.35,borderWidth:2,yAxisID:'lux'} // Dataset ánh sáng (trục Y phải)
    ]},
    options:{
      responsive:true,              // Tự động điều chỉnh kích thước
      maintainAspectRatio:false,    // Không giữ tỷ lệ khung hình
      animation:false,               // Tắt animation để hiển thị nhanh hơn
      scales:{
        x:{
          ticks:{
            maxTicksLimit: 8,     // Tối đa 8 nhãn trên trục X
            maxRotation: 45,      // Xoay nhãn tối đa 45 độ
            minRotation: 0        // Xoay nhãn tối thiểu 0 độ
          }
        },
        y:{beginAtZero:false},    // Trục Y bên trái (nhiệt độ, độ ẩm)
        lux:{beginAtZero:true,position:'right',grid:{drawOnChartArea:false}} // Trục Y bên phải (ánh sáng)
      }
    }
  });
  
  // Biểu đồ Dust (Bụi) - Hiển thị nồng độ bụi theo thời gian
  const dustLabels=[], dustSeriesDust=[]; // Mảng chứa nhãn và dữ liệu bụi
  const dustChartEl = document.getElementById('dustChart');
  const DUST_CHART_POINTS = 5; // Số điểm dữ liệu hiển thị trên biểu đồ
  const dustChart = dustChartEl ? new Chart(dustChartEl,{
    type:'line',
    data:{labels:dustLabels,datasets:[
      {label:'Dust (%)',data:dustSeriesDust,borderColor:'rgb(234,88,12)',backgroundColor:'rgba(234,88,12,.15)',tension:.35,borderWidth:2}
    ]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,
      scales:{y:{beginAtZero:true,suggestedMax:100}} // Trục Y từ 0-100%
    }
  }):null;
  
  // Biểu đồ CO2 - Hiển thị nồng độ CO2 theo thời gian
  const co2Labels=[], co2SeriesCo2=[]; // Mảng chứa nhãn và dữ liệu CO2
  const co2ChartEl = document.getElementById('co2Chart');
  const CO2_CHART_POINTS = 5; // Số điểm dữ liệu hiển thị trên biểu đồ
  const co2Chart = co2ChartEl ? new Chart(co2ChartEl,{
    type:'line',
    data:{labels:co2Labels,datasets:[
      {label:'CO₂ (%)',data:co2SeriesCo2,borderColor:'rgb(37,99,235)',backgroundColor:'rgba(37,99,235,.15)',tension:.35,borderWidth:2}
    ]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,
      scales:{y:{beginAtZero:true,suggestedMax:100}} // Trục Y từ 0-100%
    }
  }):null;
  
  // Biểu đồ Rain (Mưa) - Hiển thị mức độ mưa theo thời gian
  const rainLabels=[], rainSeriesRain=[]; // Mảng chứa nhãn và dữ liệu mưa
  const rainChartEl = document.getElementById('rainChart');
  const RAIN_CHART_POINTS = 5; // Số điểm dữ liệu hiển thị trên biểu đồ
  const rainChart = rainChartEl ? new Chart(rainChartEl,{
    type:'line',
    data:{labels:rainLabels,datasets:[
      {label:'Mưa (%)',data:rainSeriesRain,borderColor:'rgb(59,130,246)',backgroundColor:'rgba(59,130,246,.15)',tension:.35,borderWidth:2}
    ]},
    options:{responsive:true,maintainAspectRatio:false,animation:false,
      scales:{y:{beginAtZero:true,suggestedMax:100}} // Trục Y từ 0-100%
    }
  }):null;
  
  // ===== HÀM ĐỊNH DẠNG THỜI GIAN =====
  // Tạo formatter để chuyển đổi thời gian sang múi giờ Việt Nam
  const timeFormatterRaw = new Intl.DateTimeFormat('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit',hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false});
  
  // Hàm format thời gian theo định dạng Việt Nam (chỉ lấy giờ:phút:giây)
  const formatVI = (date)=>{
    const dt = date instanceof Date ? date : new Date(date);
    if (Number.isNaN(dt.getTime())) return ""; // Kiểm tra date hợp lệ
    const parts=timeFormatterRaw.formatToParts(dt).reduce((out,part)=>{
      out[part.type]=part.value;
      return out;
    },{});
    const time=`${parts.hour}:${parts.minute}:${parts.second}`;
    return time;
  };
  
  // Debug: Log thời gian hiện tại để kiểm tra
  console.log('Current Vietnam time:', formatVI(new Date()));
  
  // ===== BIẾN QUẢN LÝ TRẠNG THÁI CẢNH BÁO VÀ KẾT NỐI =====
  const alertBanner = document.getElementById('alertBanner'); // Banner cảnh báo
  const alertDustEl = document.getElementById('alertDust');   // Phần tử hiển thị giá trị bụi trong cảnh báo
  const alertCo2El = document.getElementById('alertCo2');     // Phần tử hiển thị giá trị CO2 trong cảnh báo
  let hasRecentMQTTData = false; // Cờ đánh dấu có dữ liệu MQTT gần đây không
  let deviceConnected = false;   // Trạng thái kết nối của thiết bị ESP32
  let mqttConnected = false;     // Trạng thái kết nối MQTT broker
  let lastDeviceSeen = 0;        // Thời điểm nhận dữ liệu cuối cùng từ thiết bị (legacy)
  let lastStatusSeen = 0;        // Thời điểm nhận status cuối cùng (legacy)
  let lastKnownStatus = 'unknown'; // Trạng thái thiết bị được biết cuối cùng (legacy)
  
  // Cơ chế phát hiện kết nối mạnh mẽ dựa trên tín hiệu dương và debounce
  let lastPositiveSignalMs = 0;  // Thời điểm nhận tín hiệu dương cuối (data/heartbeat/status=online)
  let pendingOfflineSince = 0;   // Thời điểm bắt đầu đếm cho debounce offline
  let alertVisible = false;      // Trạng thái hiển thị của banner cảnh báo
  const ONLINE_WINDOW_MS = 20000;   // Cửa sổ thời gian 20s - nếu có tín hiệu trong 20s => online
  const OFFLINE_DEBOUNCE_MS = 5000; // Thời gian debounce 5s - cần im lặng 5s mới chuyển sang offline
  
  // ===== CÁC HÀM TIỆN ÍCH =====
  // Hàm set giá trị thống kê lên card
  // el: element DOM, val: giá trị, suf: hậu tố (đơn vị), d: số chữ số thập phân
  const setStat=(el,val,suf,d=1)=>{ el.textContent=Number.isFinite(val)?(d?val.toFixed(d):Math.round(val))+suf:'--'; };
  
  // Hàm thêm/xóa class cảnh báo cho card
  const setCardAlert=(cardId,isAlert)=>{
    const card=document.getElementById(cardId);
    if(!card) return;
    if(isAlert) card.classList.add('stat-alert'); // Thêm class cảnh báo
    else card.classList.remove('stat-alert');      // Xóa class cảnh báo
  };
  
  // ===== QUẢN LÝ TRẠNG THÁI PENDING CHO MỖI THIẾT BỊ =====
  // Khi gửi lệnh điều khiển, thiết bị sẽ ở trạng thái "pending" (chờ xử lý)
  // cho đến khi nhận được phản hồi ACK hoặc timeout
  const pendingState = { den1:false, den2:false, den3:false }; // Trạng thái pending của 3 thiết bị
  const pendingTimers = { den1:null, den2:null, den3:null };   // Timer để tự động clear pending sau timeout
  
  // Hàm set trạng thái pending cho một thiết bị
  function setPending(device, isPending){
    if(!(device in pendingState)) return;
    pendingState[device] = !!isPending;
    const map = { den1:'#sw1', den2:'#sw2', den3:'#sw3' }; // Map thiết bị với switch ID
    const sw = $(map[device]);
    if (sw){
      const card = sw.closest('.device'); // Tìm card chứa switch
      if (card){
        if (isPending) card.classList.add('device-pending');    // Thêm hiệu ứng pending
        else card.classList.remove('device-pending');           // Xóa hiệu ứng pending
      }
      // Disable switch khi đang pending hoặc thiết bị không kết nối
      sw.disabled = isPending || !deviceConnected;
    }
  }
  
  // Hàm bắt đầu trạng thái pending (khi gửi lệnh)
  function startPending(device){
    setPending(device, true);
    if (pendingTimers[device]) clearTimeout(pendingTimers[device]); // Clear timer cũ nếu có
    // Tự động clear pending sau ACTION_TIMEOUT_MS nếu không nhận được ACK
    pendingTimers[device] = setTimeout(()=>{
      setPending(device, false);
    }, ACTION_TIMEOUT_MS);
  }
  
  // Hàm clear trạng thái pending (khi nhận được ACK)
  function clearPending(device){
    setPending(device, false);
    if (pendingTimers[device]){ 
      clearTimeout(pendingTimers[device]); 
      pendingTimers[device]=null; 
    }
  }
  
  // ===== HÀM KIỂM TRA VÀ CẬP NHẬT TRẠNG THÁI KẾT NỐI THIẾT BỊ =====
  // Sử dụng cơ chế "positive signal + debounce" để xác định thiết bị online/offline
  function recomputeConnection() {
    const now = Date.now();
    const withinWindow = (now - lastPositiveSignalMs) <= ONLINE_WINDOW_MS;
    
    // Nếu còn trong cửa sổ online (có tín hiệu trong 20s qua)
    if (withinWindow) {
      pendingOfflineSince = 0; // Reset bộ đếm offline
      if (!deviceConnected) {
        deviceConnected = true;
        updateDeviceControls(); // Cập nhật UI
        console.log('Device connected');
      }
      return;
    }
    
    // Quá hạn cửa sổ online => bắt đầu đếm debounce
    if (pendingOfflineSince === 0) pendingOfflineSince = now;
    const elapsed = now - pendingOfflineSince;
    
    // Nếu đã im lặng đủ lâu (5s) thì mới chuyển sang offline
    if (elapsed >= OFFLINE_DEBOUNCE_MS && deviceConnected) {
      deviceConnected = false;
      updateDeviceControls(); // Cập nhật UI
      console.log('Device disconnected');
    }
  }
  
  // ===== HÀM CẬP NHẬT TRẠNG THÁI CÁC NÚT ĐIỀU KHIỂN =====
  // Enable/disable các switch dựa trên trạng thái kết nối
  function updateDeviceControls() {
    const switches = ['#sw1', '#sw2', '#sw3'];
    switches.forEach(swId => {
      const switchEl = $(swId);
      if (switchEl) {
        // Xác định thiết bị tương ứng
        const device = swId==='#sw1'?'den1':swId==='#sw2'?'den2':'den3';
        // Disable switch nếu thiết bị không kết nối hoặc đang pending
        switchEl.disabled = !deviceConnected || pendingState[device];
        const deviceCard = switchEl.closest('.device');
        if (deviceCard) { 
          deviceCard.classList.remove('device-disconnected'); // Xóa class ngắt kết nối
        }
      }
    });
    
    // Cập nhật phần tử hiển thị trạng thái kết nối
    const statusEl = '#deviceStatus' && document.getElementById('deviceStatus');
    if (statusEl) {
      statusEl.style.display = '';
      statusEl.textContent = deviceConnected ? 'Thiết bị đã kết nối' : 'Thiết bị đã ngắt kết nối';
      statusEl.className = deviceConnected ? 'status-connected' : 'status-disconnected';
    }
  }
  
  // ===== HÀM CHUYỂN ĐỔI GIÁ TRỊ =====
  // Chuyển đổi giá trị sang number, trả về null nếu không hợp lệ
  const toNumber=(val)=>{
    if(val===null || typeof val==='undefined') return null;
    if(typeof val==='string' && !val.trim()) return null;
    const n=Number(val);
    return Number.isFinite(n)?n:null;
  };
  
  // Chuẩn hóa giá trị cảnh báo (warning) thành boolean hoặc null
  const normalizeWarning=(val)=>{
    if(val===null || typeof val==='undefined') return null;
    if(typeof val==='boolean') return val;
    if(typeof val==='number') return val!==0;
    if(typeof val==='string'){
      const s=val.trim().toLowerCase();
      if(!s) return null;
      // Các giá trị được coi là true
      return ['1','true','on','yes','warning','alert'].includes(s);
    }
    return null;
  };
  // ===== HÀM CẬP NHẬT CÁC CARD THỐNG KÊ CẢM BIẾN =====
  // Cập nhật giá trị hiển thị và trạng thái cảnh báo cho các card cảm biến
  function updateStatCards(sample){
    if(!sample) return;
    
    // Cập nhật nhiệt độ
    const tempVal=toNumber(sample.temperature);
    if(tempVal!==null){
      setStat($('#tempVal'),tempVal,'°C',1); // 1 chữ số thập phân
    }
    
    // Cập nhật độ ẩm
    const humVal=toNumber(sample.humidity);
    if(humVal!==null){
      setStat($('#humVal'),humVal,'%',0); // 0 chữ số thập phân (số nguyên)
    }
    
    // Cập nhật ánh sáng (có thể là % hoặc lux)
    const lightVal=toNumber(sample.light);
    if(lightVal!==null){
      const lightSuffix=(lightVal>=0 && lightVal<=100)?' %':' lux';
      setStat($('#luxVal'),lightVal,lightSuffix,0);
    }
    
    // Cập nhật bụi + kiểm tra ngưỡng cảnh báo
    const dustVal=toNumber(sample.dust);
    if(dustVal!==null){
      setStat($('#dustVal'),dustVal,' %',0);
      setCardAlert('dustStat', dustVal > DUST_ALERT_THRESHOLD); // Cảnh báo nếu vượt ngưỡng
    } else {
      setCardAlert('dustStat', false); // Tắt cảnh báo nếu không có dữ liệu
    }
    
    // Cập nhật CO2 + kiểm tra ngưỡng cảnh báo
    const co2Val=toNumber(sample.co2);
    if(co2Val!==null){
      setStat($('#co2Val'),co2Val,' %',0);
      setCardAlert('co2Stat', co2Val > CO2_ALERT_THRESHOLD); // Cảnh báo nếu vượt ngưỡng
    } else {
      setCardAlert('co2Stat', false); // Tắt cảnh báo nếu không có dữ liệu
    }
    
    // Cập nhật mưa + kiểm tra ngưỡng cảnh báo
    const rainVal=toNumber(sample.rain);
    if(rainVal!==null){
      setStat($('#rainVal'),rainVal,' %',0);
      setCardAlert('rainStat', rainVal > RAIN_ALERT_THRESHOLD); // Cảnh báo nếu vượt ngưỡng
    } else {
      setCardAlert('rainStat', false); // Tắt cảnh báo nếu không có dữ liệu
    }
  }
  // ===== HÀM KIỂM TRA CÓ CẦN HIỂN THỊ CẢNH BÁO HAY KHÔNG =====
  function shouldRaiseAlert(sample){
    if(!sample) return false;
    
    // Ưu tiên kiểm tra cờ warning từ dữ liệu
    const boolFlag=normalizeWarning(sample.warning);
    if(boolFlag!==null) return boolFlag;
    
    // Nếu không có cờ warning, kiểm tra ngưỡng bụi và CO2
    const dustVal=toNumber(sample.dust);
    const co2Val=toNumber(sample.co2);
    // Cảnh báo khi CẢ HAI đều vượt ngưỡng
    return dustVal!==null && co2Val!==null && dustVal>DUST_ALERT_THRESHOLD && co2Val>CO2_ALERT_THRESHOLD;
  }
  
  // ===== HÀM CẬP NHẬT TRẠNG THÁI BANNER CẢNH BÁO =====
  // Hiển thị/ẩn banner cảnh báo và cập nhật giá trị
  function updateAlertBannerState(sample){
    if(!alertBanner) return;
    const dustVal=toNumber(sample && sample.dust);
    const co2Val=toNumber(sample && sample.co2);
    const active=shouldRaiseAlert(sample); // Kiểm tra có cần cảnh báo không
    
    if(active){
      // Hiển thị banner cảnh báo
      if(!alertVisible){
        alertBanner.classList.add('alert-visible');
        alertVisible=true;
      }
      // Cập nhật giá trị bụi và CO2 trong banner
      if(alertDustEl) alertDustEl.textContent=dustVal!==null?dustVal.toFixed(0):'--';
      if(alertCo2El) alertCo2El.textContent=co2Val!==null?co2Val.toFixed(0):'--';
    }else{
      // Ẩn banner cảnh báo
      if(alertVisible){
        alertBanner.classList.remove('alert-visible');
        alertVisible=false;
      }
      if(alertDustEl) alertDustEl.textContent='--';
      if(alertCo2El) alertCo2El.textContent='--';
    }
  }
  // ===== HÀM THÊM ĐIỂM DỮ LIỆU MỚI VÀO BIỂU ĐỒ BỤI =====
  // Thêm một điểm dữ liệu mới vào biểu đồ Dust (giới hạn số điểm hiển thị)
  function pushDustChartPoint(sample){
    if(!dustChart || !sample) return;
    const dustVal=toNumber(sample.dust);
    if(dustVal===null) return; // Bỏ qua nếu không có dữ liệu
    
    // Parse timestamp
    const ts = sample.ts instanceof Date ? sample.ts : (sample.ts ? new Date(sample.ts) : new Date());
    const label = formatVI(ts) || formatVI(new Date());
    
    // Thêm vào mảng
    dustLabels.push(label);
    dustSeriesDust.push(dustVal);
    
    // Giới hạn số điểm hiển thị (xóa điểm cũ nhất nếu vượt quá)
    while(dustLabels.length>DUST_CHART_POINTS){
      dustLabels.shift();
      dustSeriesDust.shift();
    }
    dustChart.update('none'); // Cập nhật biểu đồ (không animation)
  }
  
  // ===== HÀM THÊM ĐIỂM DỮ LIỆU MỚI VÀO BIỂU ĐỒ CO2 =====
  function pushCo2ChartPoint(sample){
    if(!co2Chart || !sample) return;
    const co2Val=toNumber(sample.co2);
    if(co2Val===null) return; // Bỏ qua nếu không có dữ liệu
    
    const ts = sample.ts instanceof Date ? sample.ts : (sample.ts ? new Date(sample.ts) : new Date());
    const label = formatVI(ts) || formatVI(new Date());
    
    co2Labels.push(label);
    co2SeriesCo2.push(co2Val);
    
    // Giới hạn số điểm hiển thị
    while(co2Labels.length>CO2_CHART_POINTS){
      co2Labels.shift();
      co2SeriesCo2.shift();
    }
    co2Chart.update('none');
  }
  
  // ===== HÀM THÊM ĐIỂM DỮ LIỆU MỚI VÀO BIỂU ĐỒ MƯA =====
  function pushRainChartPoint(sample){
    if(!rainChart || !sample) return;
    const rainVal=toNumber(sample.rain);
    if(rainVal===null) return; // Bỏ qua nếu không có dữ liệu
    
    const ts = sample.ts instanceof Date ? sample.ts : (sample.ts ? new Date(sample.ts) : new Date());
    const label = formatVI(ts) || formatVI(new Date());
    
    rainLabels.push(label);
    rainSeriesRain.push(rainVal);
    
    // Giới hạn số điểm hiển thị
    while(rainLabels.length>RAIN_CHART_POINTS){
      rainLabels.shift();
      rainSeriesRain.shift();
    }
    rainChart.update('none');
  }
  // ===== HÀM XÂY DỰNG LẠI BIỂU ĐỒ BỤI TỪ DANH SÁCH RECORDS =====
  // Sử dụng khi load dữ liệu lịch sử từ API
  function rebuildDustChart(records){
    if(!dustChart || !Array.isArray(records)) return;
    
    // Clear dữ liệu cũ
    dustLabels.length=0;
    dustSeriesDust.length=0;
    
    // Lấy N điểm cuối cùng
    const window=records.slice(-DUST_CHART_POINTS);
    window.forEach(sample=>{
      const ts = sample.ts instanceof Date ? sample.ts : (sample.ts ? new Date(sample.ts) : new Date());
      dustLabels.push(formatVI(ts));
      dustSeriesDust.push(toNumber(sample.dust));
    });
    dustChart.update('none'); // Cập nhật biểu đồ
  }
  
  // ===== HÀM XÂY DỰNG LẠI BIỂU ĐỒ CO2 TỪ DANH SÁCH RECORDS =====
  function rebuildCo2Chart(records){
    if(!co2Chart || !Array.isArray(records)) return;
    
    co2Labels.length=0;
    co2SeriesCo2.length=0;
    
    const window=records.slice(-CO2_CHART_POINTS);
    window.forEach(sample=>{
      const ts = sample.ts instanceof Date ? sample.ts : (sample.ts ? new Date(sample.ts) : new Date());
      co2Labels.push(formatVI(ts));
      co2SeriesCo2.push(toNumber(sample.co2));
    });
    co2Chart.update('none');
  }
  
  // ===== HÀM XÂY DỰNG LẠI BIỂU ĐỒ MƯA TỪ DANH SÁCH RECORDS =====
  function rebuildRainChart(records){
    if(!rainChart || !Array.isArray(records)) return;
    
    rainLabels.length=0;
    rainSeriesRain.length=0;
    
    const window=records.slice(-RAIN_CHART_POINTS);
    window.forEach(sample=>{
      const ts = sample.ts instanceof Date ? sample.ts : (sample.ts ? new Date(sample.ts) : new Date());
      rainLabels.push(formatVI(ts));
      rainSeriesRain.push(toNumber(sample.rain));
    });
    rainChart.update('none');
  }
  // ===== HÀM PARSE TIMESTAMP LINH HOẠT =====
  // Xử lý nhiều định dạng timestamp khác nhau (ISO, Unix timestamp, string)
  const parseTimestamp=(val)=>{
    if(val == null) return null;
    if(val instanceof Date) return Number.isNaN(val.getTime())?null:val;
    
    const s=String(val).trim();
    if(!s) return null;
    
    // Kiểm tra Unix timestamp (số thuần)
    if(/^\d+$/.test(s)){
      const rawNum=Number(s);
      if(!Number.isFinite(rawNum)) return null;
      // Nếu >= 13 chữ số thì là milliseconds, ngược lại là seconds
      const asMillis = s.length >= 13 ? rawNum : rawNum * 1000;
      const dt=new Date(asMillis);
      return Number.isNaN(dt.getTime())?null:dt;
    }
    
    // Chuẩn hóa chuỗi thời gian (đảm bảo có 'T' giữa ngày và giờ)
    const normalized=s.includes('T')?s.replace(/\s+/g,'T'):s.replace(' ','T');
    
    // Kiểm tra có timezone hay không (Z hoặc +/-HH:MM)
    if(/(Z|[+-]\d{2}:\d{2})$/i.test(normalized)){
      const withTZ=new Date(normalized);
      return Number.isNaN(withTZ.getTime())?null:withTZ;
    }
    
    // Giả định múi giờ +07:00 (Việt Nam) nếu không có timezone
    const guessWithOffset=new Date(`${normalized}+07:00`);
    if(!Number.isNaN(guessWithOffset.getTime())) return guessWithOffset;
    
    // Fallback: parse trực tiếp
    const fallback=new Date(normalized);
    return Number.isNaN(fallback.getTime())?null:fallback;
  };
  
  let refreshing=false; // Cờ ngăn gọi API đồng thời

  // ===== HÀM LẤY DỮ LIỆU CẢM BIẾN TỪ API =====
  // Gọi API backend để lấy dữ liệu lịch sử và cập nhật UI
  async function refreshFromApi(){
    if(refreshing) return; // Ngăn gọi đồng thời
    refreshing=true;
    try{
      // Xây dựng URL với các tham số query
      const url=new URL(`${getApiBase()}/table/data`);
      url.searchParams.set('page','1');              // Trang đầu tiên
      url.searchParams.set('pageSize','15');         // Lấy 15 records
      url.searchParams.set('sortBy','createdAt');    // Sắp xếp theo thời gian tạo
      url.searchParams.set('order','desc');          // Giảm dần (mới nhất trước)
      url.searchParams.set('tz','Asia/Ho_Chi_Minh'); // Múi giờ Việt Nam
      url.searchParams.set('_t', Date.now());        // Cache busting: tránh cache cũ
      
      // Gửi request với cache disabled
      const res=await fetch(url.toString(), {
        cache: 'no-cache',
        headers: {
          'Cache-Control': 'no-cache'
        }
      });
      
      if(!res.ok) throw new Error(`HTTP ${res.status}`);
      const json=await res.json();
      const items=Array.isArray(json.items)?json.items:[];
      if(items.length===0) return; // Không có dữ liệu thì thoát
      
      // ===== CHUẨN HÓA DỮ LIỆU =====
      // Xử lý nhiều định dạng field khác nhau từ API
      const normalized=items.map(it=>{
        const ts=parseTimestamp(it.createdAt??it.ts);
        const temperature=toNumber(it.temperature??it.temp);
        const humidity=toNumber(it.humidity??it.humi);
        
        // Xử lý ánh sáng (có thể là light_pct, light, hoặc lux)
        let lightVal=typeof it.light_pct!=='undefined'?it.light_pct:undefined;
        if(typeof lightVal==='undefined' && typeof it.light!=='undefined') lightVal=it.light;
        if(typeof lightVal==='undefined' && typeof it.lux!=='undefined') lightVal=it.lux;
        const light=toNumber(lightVal);
        
        // Xử lý các cảm biến khác (hỗ trợ nhiều tên field)
        const dust=toNumber(it.dust ?? it.pm ?? it.pm10 ?? it.dust_pct);
        const co2=toNumber(it.co2 ?? it.co ?? it.co_ppm);
        const rain=toNumber(it.rain ?? it.rain_pct);
        
        // Xử lý cờ cảnh báo
        const warningRaw=normalizeWarning(it.warning);
        const warning=warningRaw!==null?warningRaw:normalizeWarning(it.alert);
        
        return {ts,temperature,humidity,light,dust,co2,rain,warning};
      }).filter(r=>r.ts); // Chỉ giữ record có timestamp hợp lệ
      
      // Debug: Log dữ liệu để kiểm tra
      console.log('Raw items from API:', items.slice(0, 3));
      console.log('Parsed timestamps:', normalized.slice(0, 3).map(n => ({ 
        raw: n.ts, 
        formatted: formatVI(n.ts) 
      })));
      
      // Luôn sử dụng dữ liệu API để cập nhật real-time
      console.log('Using API data for real-time updates');
      if(!normalized.length) return;
      
      // ===== CẬP NHẬT BIỂU ĐỒ CHÍNH (Nhiệt độ, Độ ẩm, Ánh sáng) =====
      normalized.sort((a,b)=>a.ts-b.ts); // Sắp xếp theo thời gian tăng dần
      
      // Clear dữ liệu cũ
      labels.length=0; dT.length=0; dH.length=0; dL.length=0;
      
      // Thêm dữ liệu mới
      normalized.forEach(r=>{
        labels.push(formatVI(r.ts));
        dT.push(Number.isFinite(r.temperature)?r.temperature:null);
        dH.push(Number.isFinite(r.humidity)?r.humidity:null);
        dL.push(Number.isFinite(r.light)?r.light:null);
      });
      chart.update('none'); // Cập nhật biểu đồ
      
      // ===== CẬP NHẬT UI VỚI DỮ LIỆU MỚI NHẤT =====
      const latest=normalized[normalized.length-1]; // Lấy record mới nhất
      const prev=normalized.length>1?normalized[normalized.length-2]:null; // Record trước đó (nếu có)
      
      updateStatCards(latest);          // Cập nhật các card thống kê
      updateAlertBannerState(latest);   // Cập nhật banner cảnh báo
      rebuildDustChart(normalized);     // Xây dựng lại biểu đồ bụi
      rebuildCo2Chart(normalized);      // Xây dựng lại biểu đồ CO2
      rebuildRainChart(normalized);     // Xây dựng lại biểu đồ mưa
      
      // LÚU Ý: API chỉ cung cấp dữ liệu lịch sử, KHÔNG dùng để xác định thiết bị online
      // Không cập nhật lastDeviceSeen ở đây để tránh hiểu nhầm thiết bị vẫn còn online
    }catch(err){
      console.warn('fetch sensor data failed', err);
    }finally{
      refreshing=false; // Reset cờ
    }
  }

  // ===== QUẢN LÝ TRẠNG THÁI SWITCH TRONG LOCALSTORAGE(lưu trạng thái đèn) =====
  const LS_STATE='switch_state_all'; // Key lưu trạng thái switch
  
  // Đọc trạng thái switch từ localStorage
  const readState=()=>{ 
    try{
      return JSON.parse(localStorage.getItem(LS_STATE)||'{}')
    }catch{
      return{}
    } 
  };
  
  // Ghi trạng thái switch vào localStorage
  const writeState=(st)=>localStorage.setItem(LS_STATE,JSON.stringify(st));
  
  // Set switch mà không trigger event 'change' (dùng khi restore state)
  const setSwitchSilently=(id,chk)=>{ 
    const el=$(id); 
    if(!el) return; 
    el.dataset.restoring="1"; // Đánh dấu đang restore để không xử lý event
    el.checked=!!chk; 
    setTimeout(()=>delete el.dataset.restoring,0); // Xóa flag sau khi hoàn tất
  };
  
  // Khôi phục trạng thái switch từ localStorage khi load trang
  const restoreSwitches=()=>{ 
    const st=readState(); 
    setSwitchSilently('#sw1', st.den1==='ON'); 
    setSwitchSilently('#sw2', st.den2==='ON'); 
    setSwitchSilently('#sw3', st.den3==='ON'); 
  };

  // ===== QUẢN LÝ LỊCH SỬ HÀNH ĐỘNG (ACTION LOGS) =====
  const LS_LOG='action_logs_all'; // Key lưu action logs
  
  // Đọc logs từ localStorage
  const readLogs=()=>{ 
    try{
      return JSON.parse(localStorage.getItem(LS_LOG)||'[]')
    }catch{
      return[]
    } 
  };
  
  // Ghi logs vào localStorage
  const writeLogs=(a)=>localStorage.setItem(LS_LOG,JSON.stringify(a));
  
  // ===== THÊM LOG HÀNH ĐỘNG TỪ WEB UI =====
  // Ghi lại mỗi lần user bật/tắt thiết bị từ web
  function pushLocalLog(device,isOn){
    const logs=readLogs();
    
    // Format timestamp theo múi giờ Việt Nam
    const tsParts=new Intl.DateTimeFormat('vi-VN',{
      timeZone:'Asia/Ho_Chi_Minh',
      year:'numeric',
      month:'2-digit',
      day:'2-digit',
      hour:'2-digit',
      minute:'2-digit',
      second:'2-digit',
      hour12:false
    }).formatToParts(new Date()).reduce((a,p)=>(a[p.type]=p.value,a),{});
    
    const ts=`${tsParts.year}-${tsParts.month}-${tsParts.day} ${tsParts.hour}:${tsParts.minute}:${tsParts.second}`;
    const id='W-'+(Date.now()%100000); // ID duy nhất cho log (W = Web)
    
    // Thêm log mới
    logs.push({
      ts,
      id,
      device,
      act:'set',
      val:isOn?'ON':'OFF',
      note:'from Home UI',
      status:'pending', // Đang chờ xác nhận từ thiết bị
      origin:'web'      // Nguồn gốc từ web
    });
    
    writeLogs(logs);
    localStorage.setItem('esp32_last_seen', Date.now()); // Cập nhật thời gian thấy thiết bị
  }
  
  // ===== HỢP NHẤT PHẢN HỒI ACK TỪ ESP32 =====
  // Cập nhật log khi nhận được phản hồi từ thiết bị
  function mergeAck(ack){
    if(!ack) return;
    const logs=readLogs(); 
    let updated=false;
    
    // Tìm log có ID tương ứng và cập nhật
    if(ack.id){
      for(const r of logs){
        if(r.id===ack.id){ 
          r.status=ack.status||'ok'; // Cập nhật trạng thái (ok/error)
          r.note=ack.note||r.note;   // Cập nhật ghi chú nếu có
          r.val=ack.val||r.val;      // Cập nhật giá trị nếu có
          r.act=ack.act||r.act;      // Cập nhật action nếu có
          r.device=ack.device||r.device; // Cập nhật device nếu có
          updated=true; 
          break; 
        }
      }
    }
    
    // Nếu không tìm thấy log cũ, tạo log mới từ ACK
    if(!updated){
      const base = ack.ts ? new Date(String(ack.ts).replace(' ','T')) : new Date();
      const p=new Intl.DateTimeFormat('vi-VN',{
        timeZone:'Asia/Ho_Chi_Minh',
        year:'numeric',
        month:'2-digit',
        day:'2-digit',
        hour:'2-digit',
        minute:'2-digit',
        second:'2-digit',
        hour12:false
      }).formatToParts(base).reduce((a,x)=>(a[x.type]=x.value,a),{});
      
      const ts=`${p.year}-${p.month}-${p.day} ${p.hour}:${p.minute}:${p.second}`;
      logs.push({
        ts,
        id:ack.id||('A-'+Date.now()%100000), // A = ACK
        device:ack.device||'unknown',
        act:ack.act||'set',
        val:ack.val||'',
        note:ack.note||'',
        status:ack.status||'ok',
        origin:'esp' // Nguồn gốc từ ESP32
      });
    }
    
    writeLogs(logs);
  }

  // ===== MQTT CONNECTION & MESSAGING =====
  let client=null; // MQTT client instance
  const cmdQueue=[]; // Hàng đợi lệnh khi MQTT chưa kết nối
  
  // ===== FLUSH COMMAND QUEUE =====
  // Gửi tất cả lệnh đang chờ trong queue khi MQTT kết nối
  function flushQueue(){
    if(!client || !client.connected) return;
    while(cmdQueue.length){
      const raw = cmdQueue.shift();
      try{ 
        client.publish(TOPIC_CMD, raw, {qos:0,retain:false}); 
      }catch{}
    }
  }
  
  // ===== PUBLISH COMMAND QUA MQTT =====
  // Gửi lệnh điều khiển tới ESP32 qua MQTT
  function publishCmd(raw){
    if(!client || !client.connected){
      // Nếu MQTT chưa kết nối, thêm vào queue để gửi sau
      console.warn('MQTT chưa kết nối, sẽ gửi lại khi kết nối');
      cmdQueue.push(raw);
      const el = document.getElementById('apiStatus');
      if (el) el.textContent = 'MQTT offline, sẽ gửi khi kết nối lại';
      return;
    }
    // Gửi lệnh ngay lập tức
    client.publish(TOPIC_CMD, raw, {qos:0,retain:false});
  }
  
  // ===== HÀM bật tắt đèn THIẾT BỊ ON/OFF =====
  // Gửi lệnh bật/tắt thiết bị và lưu lịch sử
  function toggleDevice(device,isOn){
    // Kiểm tra thiết bị có kết nối không
    if (!deviceConnected) {
      console.warn('Cannot control device - device disconnected');
      return;
    }
    
    // Kiểm tra thiết bị có đang pending không (đang chờ xử lý lệnh trước đó)
    if (pendingState[device]){ 
      console.warn('Action in progress, ignore'); 
      return; 
    }
    
    startPending(device); // Bắt đầu trạng thái pending
    
    // Gửi lệnh MQTT với format: led:<pin>:on/off
    const pin=PIN[device];
    publishCmd(`led:${pin}:${isOn?'on':'off'}`);
    
    // Lưu trạng thái vào localStorage
    const st=readState(); 
    st[device]=isOn?'ON':'OFF'; 
    writeState(st);
    
    // ===== LƯU LỊCH SỬ HÀNH ĐỘNG VÀO BACKEND =====
    const body = { 
      device: SERVER_DEVICE[device], // Tên thiết bị trong database
      action: isOn ? 'ON' : 'OFF' 
    };
    
    fetch(`${getApiBase()}/table/action`, { 
      method:'POST', 
      headers:{'Content-Type':'application/json'}, 
      body: JSON.stringify(body) 
    })
      .then(r => {
        const ok = r.ok;
        const el = document.getElementById('apiStatus');
        if (el) el.textContent = ok ? 'Saved action to backend' : `Save failed (${r.status})`;
      })
      .catch(() => {
        const el = document.getElementById('apiStatus');
        if (el) el.textContent = 'Save failed (network)';
      });
  }
  // ===== KẾT NỐI MQTT VÀ XỬ LÝ MESSAGE =====
  // Dashboard lắng nghe MQTT để nhận dữ liệu real-time từ ESP32
  function connect(){
    try{
      // ===== TẠO MQTT CLIENT =====
      client=mqtt.connect(MQTT_URL,{
        clientId:'web_home_'+Math.random().toString(16).slice(2), // ID ngẫu nhiên cho mỗi session
        username:MQTT_USER,
        password:MQTT_PASS,
        clean:true,           // Clean session
        keepalive:60,         // Gửi ping mỗi 60s
        reconnectPeriod:2000, // Thử kết nối lại sau 2s nếu mất kết nối
        connectTimeout:30000  // Timeout 30s
      });
      
      // ===== SỰ KIỆN: KẾT NỐI THÀNH CÔNG =====
      client.on('connect',()=>{ 
        mqttConnected = true;
        console.log('MQTT broker connected');
        
        // Chờ status từ thiết bị để xác thực online; mặc định coi là ngắt kết nối
        deviceConnected = false; 
        updateDeviceControls();
        
        // Subscribe tất cả các topic cần thiết
        client.subscribe([TOPIC_DATA,TOPIC_ACK,TOPIC_STATUS,TOPIC_HEART],{qos:0});
        
        // Reset các biến nhận diện trạng thái, chờ tín hiệu dương để vào online
        lastKnownStatus = 'unknown';
        lastStatusSeen = 0;
        lastDeviceSeen = 0;
        lastPositiveSignalMs = 0;
        pendingOfflineSince = 0;
        
        flushQueue(); // Gửi các lệnh đang chờ trong queue
        publishCmd('getstate'); // Yêu cầu thiết bị gửi trạng thái hiện tại
      });
      
      // ===== SỰ KIỆN: NHẬN MESSAGE =====
      client.on('message',(topic,buf)=>{
        
        // ----- XỬ LÝ TOPIC: esp32/status (Last Will Testament) -----
        // Theo dõi trạng thái online/offline của ESP32
        if(topic===TOPIC_STATUS){
          const status = buf.toString().trim().toLowerCase();
          const next = status === 'online'; // true nếu online, false nếu offline
          if (next !== deviceConnected){ 
            deviceConnected = next; 
            updateDeviceControls(); 
            console.log('Device status changed:', status);
          }
          return;
        }
        
        // ----- XỬ LÝ TOPIC: esp32/data (Dữ liệu cảm biến) -----
        if(topic===TOPIC_DATA){
          let o; 
          try{
            o=JSON.parse(buf.toString()) // Parse JSON
          }catch{
            return // Bỏ qua nếu không phải JSON hợp lệ
          }
          
          // ===== PARSE DỮ LIỆU CẢM BIẾN =====
          // Hỗ trợ nhiều tên field khác nhau
          const t = toNumber(o.temperature ?? o.temp);
          const h = toNumber(o.humidity   ?? o.humi);
          
          // Xử lý ánh sáng (có thể là %, lux, hoặc giá trị raw 0-4095)
          let l = toNumber(o.light_pct ?? o.lux);
          if(l===null){
            const lightRaw = toNumber(o.light);
            if(lightRaw!==null){
              // Chuyển đổi từ 0-4095 sang 0-100%
              const clamped = Math.max(0, Math.min(4095, Math.trunc(lightRaw)));
              l = Math.round((clamped / 4095) * 100);
            }
          }
          
          // Parse timestamp
          const tsRaw = o.ts ?? o.timestamp ?? o.createdAt ?? null;
          const tsDate = parseTimestamp(tsRaw) || new Date();
          
          // Parse các cảm biến khác
          const dust = toNumber(o.dust ?? o.pm ?? o.pm10 ?? o.dust_pct);
          const co2 = toNumber(o.co2 ?? o.co ?? o.co_ppm);
          const rain = toNumber(o.rain ?? o.rain_pct);
          const warningFlag = normalizeWarning(typeof o.warning!=='undefined'?o.warning:o.alert);
          
          // Tạo object sample
          const sample = {ts:tsDate,temperature:t,humidity:h,light:l,dust,co2,rain,warning:warningFlag};
          
          // ===== CẬP NHẬT UI VỚI DỮ LIỆU REAL-TIME =====
          updateStatCards(sample);         // Cập nhật các card thống kê
          updateAlertBannerState(sample);  // Cập nhật banner cảnh báo
          pushDustChartPoint(sample);      // Thêm điểm vào biểu đồ bụi
          pushCo2ChartPoint(sample);       // Thêm điểm vào biểu đồ CO2
          pushRainChartPoint(sample);      // Thêm điểm vào biểu đồ mưa
          
          hasRecentMQTTData = true; // Đánh dấu có dữ liệu MQTT gần đây
          
          // Lưu thời điểm nhận dữ liệu (positive signal -> thiết bị online)
          localStorage.setItem('esp32_last_seen', Date.now());
          lastDeviceSeen = Date.now();
          
          // LƯU Ý: Không thay đổi trạng thái kết nối ở đây
          // Vẫn ưu tiên vẽ dữ liệu theo API để đồng bộ chart
        }
        
        // ----- XỬ LÝ TOPIC: esp32/ack (Phản hồi từ ESP32) -----
        if(topic===TOPIC_ACK){
          const raw = buf.toString();
          
          // ===== PARSE JSON ACK (Định dạng mới) =====
          let ackJson=null; 
          try{
            ackJson=JSON.parse(raw)
          }catch{}
          
          if(ackJson && ackJson.device){
            // ACK có định dạng: {device: "den1", state: "ON", ...}
            const on=String(ackJson.state).toUpperCase()==='ON';
            
            // Cập nhật UI switch tương ứng
            if(ackJson.device==='den1') setSwitchSilently('#sw1',on);
            if(ackJson.device==='den2') setSwitchSilently('#sw2',on);
            if(ackJson.device==='den3') setSwitchSilently('#sw3',on);
            
            // Lưu trạng thái vào localStorage
            const st=readState(); 
            st[ackJson.device]=on?'ON':'OFF'; 
            writeState(st);
            
            clearPending(ackJson.device); // Clear trạng thái pending
            updateDeviceControls();
            mergeAck(ackJson); // Cập nhật action log
            return;
          }
          
          // ===== FALLBACK: PARSE PLAIN TEXT ACK (Định dạng cũ) =====
          // Format: "PIN5=on" hoặc "PIN18=off"
          const s = raw.trim();
          const pinMatch = s.match(/PIN(\d+)=(on|off)/i);
          if(pinMatch){
            const pin = Number(pinMatch[1]);
            const on = pinMatch[2].toLowerCase()==='on';
            
            // Map pin sang device key
            const pinToDevice = { 5:'den1', 18:'den2', 19:'den3' };
            const dev = pinToDevice[pin];
            
            if(dev){
              // Cập nhật UI
              if(dev==='den1') setSwitchSilently('#sw1',on);
              if(dev==='den2') setSwitchSilently('#sw2',on);
              if(dev==='den3') setSwitchSilently('#sw3',on);
              
              const st=readState(); 
              st[dev]=on?'ON':'OFF'; 
              writeState(st);
              
              clearPending(dev);
              updateDeviceControls();
            }
            return;
          }
          
          // ===== XỬ LÝ: ALL=ON/OFF (Bật/tắt tất cả) =====
          const allMatch = s.match(/ALL\s*=\s*(ON|OFF)/i);
          if(allMatch){
            const on = allMatch[1].toUpperCase()==='ON';
            
            // Cập nhật tất cả switch
            setSwitchSilently('#sw1',on); 
            setSwitchSilently('#sw2',on); 
            setSwitchSilently('#sw3',on);
            
            const st=readState(); 
            st.den1=on?'ON':'OFF'; 
            st.den2=on?'ON':'OFF'; 
            st.den3=on?'ON':'OFF'; 
            writeState(st);
            
            clearPending('den1'); 
            clearPending('den2'); 
            clearPending('den3'); 
            updateDeviceControls();
            return;
          }
          return;
        }
      });
      
      // ===== SỰ KIỆN: MẤT KẾT NỐI MQTT BROKER =====
      // Khi mất kết nối broker -> tắt điều khiển ngay lập tức
      const onMqttDown = ()=>{ 
        mqttConnected=false; 
        deviceConnected=false; 
        updateDeviceControls();
        console.log('MQTT connection lost');
      };
      
      client.on('close', onMqttDown);   // Kết nối đóng
      client.on('offline', onMqttDown); // Client offline
      client.on('error', onMqttDown);   // Lỗi kết nối
      
    }catch(e){
      console.warn('MQTT init error:', e);
    }
  }

  // ===== GẮN SỰ KIỆN CHO CÁC SWITCH =====
  // Lắng nghe sự kiện change để điều khiển thiết bị
  $('#sw1').addEventListener('change', e=>{ 
    if(e.target.dataset.restoring) return; // Bỏ qua nếu đang restore state
    const on=e.target.checked; 
    toggleDevice('den1',on);    // Gửi lệnh điều khiển
    pushLocalLog('den1',on);    // Ghi log
  });
  
  $('#sw2').addEventListener('change', e=>{ 
    if(e.target.dataset.restoring) return; 
    const on=e.target.checked; 
    toggleDevice('den2',on); 
    pushLocalLog('den2',on); 
  });
  
  $('#sw3').addEventListener('change', e=>{ 
    if(e.target.dataset.restoring) return; 
    const on=e.target.checked; 
    toggleDevice('den3',on); 
    pushLocalLog('den3',on); 
  });

  // ===== KHỞI ĐỘNG ỨNG DỤNG =====
  restoreSwitches();     // Bước 1: Khôi phục trạng thái switch từ localStorage
  updateDeviceControls(); // Bước 2: Khởi tạo trạng thái điều khiển (ban đầu là ngắt kết nối)
  connect();             // Bước 3: Kết nối MQTT
  
  // ===== LOAD DỮ LIỆU BAN ĐẦU TỪ API =====
  // Chỉ load nếu không nhận được dữ liệu MQTT trong 10 giây
  setTimeout(() => {
    if (labels.length === 0) {
      console.log('No MQTT data received, loading from API');
      refreshFromApi().catch(console.warn);
    }
  }, 10000);
  
  // ===== ĐỊNH KỲ LÀM MỚI DỮ LIỆU TỪ API =====
  // Refresh mỗi 5 giây để đồng bộ dữ liệu lịch sử
  setInterval(()=>{ 
    console.log('Refreshing data from API every 5 seconds');
    refreshFromApi().catch(console.warn);
  }, REFRESH_INTERVAL_MS);
  
  // ===== LẮNG NGHE SỰ KIỆN TRANG =====
  
  // Khi trang được hiển thị lại (back/forward navigation)
  window.addEventListener('pageshow', restoreSwitches);
  
  // Khi tab được kích hoạt lại
  document.addEventListener('visibilitychange',()=>{ 
    if(!document.hidden && !hasRecentMQTTData){ 
      refreshFromApi().catch(console.warn); // Refresh nếu không có dữ liệu MQTT gần đây
    } 
  });
  
  // ===== RESET CỜ MQTT MỖI 2 PHÚT =====
  // Cho phép API cập nhật nếu MQTT ngừng gửi dữ liệu
  setInterval(() => {
    hasRecentMQTTData = false;
    console.log('Reset MQTT flag - allowing API updates');
  }, 2 * 60 * 1000);
  
  // ===== QUẢN LÝ CẤU HÌNH API BASE URL =====
  // Giao diện cho phép user thay đổi địa chỉ API backend
  const apiInput = document.getElementById('apiInput');   // Input field nhập API URL
  const apiSave  = document.getElementById('apiSave');    // Button lưu API URL
  const apiStatus= document.getElementById('apiStatus');  // Element hiển thị trạng thái
  
  // Hiển thị API URL hiện tại trong input
  if (apiInput) apiInput.value = getApiBase();
  
  // Xử lý khi user click nút Save
  if (apiSave) apiSave.addEventListener('click', async () => {
    const val = (apiInput && apiInput.value) ? apiInput.value.trim() : '';
    
    // Validate input không rỗng
    if (!val) { 
      if (apiStatus) apiStatus.textContent = 'Please enter API base URL'; 
      return; 
    }
    
    // Lưu API URL vào localStorage
    setApiBase(val);
    if (apiStatus) apiStatus.textContent = 'Testing...';
    
    // Kiểm tra kết nối tới API bằng cách gọi /health endpoint
    try {
      const resp = await fetch(`${getApiBase()}/health`, { method: "GET" });
      if (resp.ok) {
        apiStatus.textContent = 'Connected'; // Kết nối thành công
      } else {
        apiStatus.textContent = `Cannot connect (${resp.status})`; // Lỗi HTTP
      }
    } catch {
      if (apiStatus) apiStatus.textContent = 'Cannot connect (network)'; // Lỗi network
    }
  });
});
