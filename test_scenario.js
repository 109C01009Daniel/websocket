
import ws from 'k6/ws';
import { check } from 'k6';

// --- 測試配置 ---
// 這些是您可以調整的參數
const meetingName = 'k6-test-room';
const sessionDuration = 30 * 1000; // 每個虛擬用戶持續 30 秒 (單位: 毫秒)
const heartbeatInterval = 25 * 1000; // 每 25 秒發送一次心跳
const chatInterval = 5 * 1000; // 每 5 秒發送一次聊天訊息

export default function () {
  // 伺服器 URL，請確保與您伺服器的設定一致
  const url = `wss://cctai.com.tw:3009`;

  // 連接到 WebSocket 伺服器
  const res = ws.connect(url, null, function (socket) {
    // 1. 當連線成功建立時 (onopen)
    socket.on('open', () => {
      // 1.1. 構造 'join' 訊息，模擬用戶加入房間
      // __VU 是 k6 提供的虛擬用戶 ID，__ITER 是迭代次數
      const username = `k6_user_${__VU}`;
      const joinMsg = {
        type: 'join',
        username: username,
        language: 'en',
        meetingName: meetingName,
        isHost: __VU === 1, // 讓第一個用戶當主持人
      };
      socket.send(JSON.stringify(joinMsg));

      // 1.2. 設定一個定時器，模擬心跳 (ping)
      // 您的伺服器日誌顯示約 30 秒一次，我們設定 25 秒來確保不會超時
      socket.setInterval(() => {
        socket.send(JSON.stringify({ type: 'ping' }));
      }, heartbeatInterval);

      // 1.3. 設定另一個定時器，模擬用戶發送聊天訊息
      socket.setInterval(() => {
        const chatMsg = {
          type: 'message',
          meetingName: meetingName,
          text: `Hello from ${username}`,
          sender: username,
        };
        socket.send(JSON.stringify(chatMsg));
      }, chatInterval);
    });

    // 2. 當從伺服器接收到訊息時 (onmessage)
    socket.on('message', (data) => {
      // 您可以在這裡添加邏輯來檢查收到的訊息
      // 例如，計算延遲或驗證內容
      const msg = JSON.parse(data);
      if (msg.type === 'pong') {
        // console.log('Received pong from server');
      }
    });

    // 3. 當連線關閉時 (onclose)
    socket.on('close', () => {
      // console.log('Connection closed.');
    });

    // 4. 設定一個總的超時，在測試持續時間結束後主動關閉連線
    socket.setTimeout(() => {
      socket.close();
    }, sessionDuration);
  });

  // 5. 使用 check 函數來驗證連線是否成功
  // 這是 k6 的斷言機制，會在最終報告中顯示成功率
  check(res, { 'WebSocket handshake successful': (r) => r && r.status === 101 });
}
