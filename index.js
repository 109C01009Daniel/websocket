const WebSocket = require('ws');
const express = require('express');
const https = require('https');
const fs = require('fs');
const path = require('path');

// 初始化 Express 應用程式
const app = express();
const port = 3009;

// 設定靜態文件目錄（可選）

// 使用 SSL/TLS 證書創建 HTTPS 伺服器
const server = https.createServer({
    key: fs.readFileSync('/var/www/html/websocket_server/certs/privkey.pem'), // 載入私鑰
    cert: fs.readFileSync('/var/www/html/websocket_server/certs/fullchain.pem') // 載入證書
}, app);

server.on('error', (err) => {
    if (err.code === 'EADDRINUSE') {
        console.error(`Port ${port} is already in use!`);
        process.exit(1);
    } else {
        console.error(`Server error: ${err.message}`);
    }
});

// 啟動伺服器
server.listen(port, () => {
    console.log(`Server is running on https://localhost:${port}`);
});

// 創建 WebSocket 伺服器
const wss = new WebSocket.Server({ server });
const rooms = {}; // 房間列表，用於管理用戶和會議

// 當用戶連接時
wss.on('connection', (socket) => {
    socket.on('message', (data) => {
        try {
            const msg = JSON.parse(data);

            switch (msg.type) {
                case 'join':
                    handleJoin(msg, socket);
                    break;

                case 'message':
                    handleMessage(msg);
                    break;

                case 'translation_message':
                    handleTranslationMessage(msg);
                    break;

                case 'ping': // 收到 ping 時回應 pong
                    console.log(`收到websocket心跳(每30秒)`);
                    socket.send(JSON.stringify({ type: 'pong' }));
                    break;
                case 'audio':
                    sendaudio(msg);
                    console.log(`收到音檔`);
                    break;
                case 'end_meeting':
                    endMeeting(msg);
                    console.log(`結束會議`);
                    break;

                case 'user_update':
                    updateUserList(msg, socket);
                    console.log(`更新使用者列表`);
                    break;

                default:
                    console.warn('未知的消息類型:', msg.type);
            }
        } catch (error) {

            console.error('接收到無法解析的訊息:', error);

        }
    });

    // 當用戶斷開連接時
    socket.on('close', () => {
        handleUserDisconnect(socket);
    });
});



/* 用戶加入處理 */
function handleJoin(msg, socket) {
    const { username, language, meetingName, isHost } = msg;

    // 初始化房間
    if (!rooms[meetingName]) {
        rooms[meetingName] = [];
    }

    // 新用戶加入房間，包含主辦者資訊
    const user = { username, language, socket, isHost: isHost || false }; // 預設為 false 如果未提供
    rooms[meetingName].push(user);

    console.log(`用戶 ${username} 已加入房間 ${meetingName}，身份: ${isHost ? '主持人' : '參與者'}`);

    // 廣播用戶列表，包括主辦者資訊
    broadcastUserList(meetingName);
}


/*廣播聊天消息   OK  */
function handleMessage(msg) {
    const { meetingName, text, sender } = msg; // 使用 'sender' 而不是 'username' 來接收發送者名稱

    // 確保會議名稱存在並且有用戶在此房間
    if (rooms[meetingName]) {
        // 直接將收到的原始消息物件進行廣播，這樣可以保留 clientSendTime 等所有欄位
        broadcastToRoom(meetingName, JSON.stringify(msg));
        console.log(`用戶: ${sender} 房間: ${meetingName} 訊息: ${text}`)
    }
    console.log(`用戶: ${sender} 房間: ${meetingName} 訊息: ${text}`)
}


/*廣播翻譯消息*/
function handleTranslationMessage(msg) {
    const { text, username, sourceLang, targetLang, meetingName } = msg;

    if (rooms[meetingName]) {
        const translationMessage = JSON.stringify({
            type: 'translation_message',
            text: text,
            sender: username,
            sourceLang: sourceLang,
            targetLang: targetLang
        });

        /// 根據目標語言篩選用戶
        const targetUsers = rooms[meetingName].filter(user =>
            user.language === targetLang && user.username !== username
        );

        // 只發送給符合條件的目標語言用戶
        targetUsers.forEach(user => {
            if (user.socket.readyState === WebSocket.OPEN) {
                console.log(`(會議: ${meetingName}) 發送翻譯 ${text} 到 ${user.username} `);
                user.socket.send(translationMessage);
            } else {
                console.warn(`WebSocket 連接關閉，無法發送消息給 ${user.username}`);
            }
        });
    } else {
        console.warn(`房間 ${meetingName} 不存在或無用戶。`);
    }
}

/*廣播翻譯音檔*/
function sendaudio(msg) {
    const { audioUrl, username, meetingName, sourceLang, targetLang } = msg;

    // 檢查房間是否存在
    if (rooms[meetingName]) {
        // 創建音訊消息
        const audioMessage = JSON.stringify({
            type: 'audio',
            audioUrl: audioUrl, // 音檔 URL
            sender: username, // 發送者
            sourceLang: sourceLang, // 來源語言
            targetLang: targetLang, // 目標語言
            meetingName: meetingName // 會議名稱
        });

        const targetUsers = rooms[meetingName].filter(user =>
            user.language === targetLang && user.username !== username
        );
        

        // 廣播音訊消息給所有房間內的用戶
        targetUsers.forEach(user => {
            if (user.socket.readyState === WebSocket.OPEN) {
                console.log(`(會議: ${meetingName}) 發送音訊消息 ${audioUrl} 到 ${user.username}`);
                user.socket.send(audioMessage); // 向用戶發送音訊消息
            } else {
                console.warn(`WebSocket 連接關閉，無法發送音訊消息給 ${user.username}`);
            }
        });
    } else {
        console.warn(`房間 ${meetingName} 不存在或無用戶。`);
    }
}



/*用戶斷開處理*/
function handleUserDisconnect(socket) {
    for (const meetingName in rooms) {
        rooms[meetingName] = rooms[meetingName].filter(user => user.socket !== socket);

        if (rooms[meetingName].length === 0) {
            delete rooms[meetingName];
        } else {
            broadcastUserList(meetingName);
        }
    }
}

/**
 * 廣播用戶列表
 */
function broadcastUserList(meetingName) {
    const userUpdateMessage = JSON.stringify({
        type: 'user_update',
        users: rooms[meetingName].map(user => ({
            username: user.username,
            language: user.language,
            isHost: user.isHost // 新增主辦者資訊
        }))
    });
    broadcastToRoom(meetingName, userUpdateMessage);
}


// 更新在線使用者
function updateUserList(msg, socket) {
    const { meetingName } = msg;
    
    if (rooms[meetingName]) {
        const userUpdateMessage = JSON.stringify({
            type: 'user_update',
            users: rooms[meetingName].map(user => ({
                username: user.username,
                language: user.language,
                isHost: user.isHost
            }))
        });
        
        if (socket.readyState === WebSocket.OPEN) {
            socket.send(userUpdateMessage);
            console.log(`已發送用戶列表給請求者，會議: ${meetingName}`);
        }
    } else {
        console.warn(`嘗試獲取不存在的會議用戶列表: ${meetingName}`);
    }
}

// 處理結束會議的函數
function endMeeting(msg) {
    const { meetingName, hostUsername } = msg;
    
    // 創建結束會議的消息，包含主持人資訊
    const endMessage = JSON.stringify({
        type: 'end_meeting',
        meetingName: meetingName,
        hostUsername: hostUsername, // 添加主持人用戶名
        message: `主持人 ${hostUsername} 已結束會議`
    });

    // 在關閉連接前先廣播結束消息
    broadcastToRoom(meetingName, endMessage);

    // 處理房間資源清理
    if (rooms[meetingName]) {
        console.log(`會議 ${meetingName} 已結束，主持人：${hostUsername}，所有參與者將被中斷連接`);
        
        // 給予一些延遲讓客戶端處理結束消息
        setTimeout(() => {
            // 關閉所有連接
            rooms[meetingName].forEach(user => {
                if (user.socket.readyState === WebSocket.OPEN) {
                    // 發送個人化的結束消息
                    const personalMessage = JSON.stringify({
                        type: 'end_meeting',
                        meetingName: meetingName,
                        hostUsername: hostUsername,
                        isHost: user.isHost, // 添加用戶角色信息
                        message: user.isHost ? 
                            '您已結束會議' : 
                            `主持人 ${hostUsername} 已結束會議`
                    });
                    user.socket.send(personalMessage);
                    user.socket.close();
                }
            });

            // 刪除房間
            delete rooms[meetingName];
            console.log(`會議房間 ${meetingName} 已清理完成`);
        }, 1000); // 給予1秒延遲
    }
}

/*廣播消息給特定房間*/
function broadcastToRoom(meetingName, message) {
    if (rooms[meetingName]) {
        rooms[meetingName].forEach(user => {
            if (user.socket.readyState === WebSocket.OPEN) {
                user.socket.send(message);
            }
        });
        console.log(`廣播消息給房間: ${meetingName} 消息: ${message}`);
    } else {
        console.warn(`嘗試廣播到不存在的房間: ${meetingName}`);
    }
}



