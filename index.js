const { default: makeWASocket, useMultiFileAuthState, DisconnectReason } = require('@whiskeysockets/baileys');
const { Boom } = require('@hapi/boom');
const qrcode = require('qrcode-terminal');
const moment = require('moment');
const cron = require('node-cron');

// Import utilities
const { readDatabase, writeDatabase, getItemById, getAdminByPhone } = require('./utils/database');
const { sendReminder } = require('./utils/reminder');
const { formatItemList, formatItemDetail, formatBorrowRequest } = require('./utils/formatter');

// Import handlers
const { handleUserMessage } = require('./handlers/userHandler');
const { handleAdminCommand } = require('./handlers/adminHandler');

class LoginPpitBot {
    constructor() {
        this.sock = null;
        this.userSessions = {};
        this.init();
    }

    async init() {
        const { state, saveCreds } = await useMultiFileAuthState('auth_info');
        
        this.sock = makeWASocket({
            auth: state,
            printQRInTerminal: true,
            logger: { level: 'warn' }
        });

        this.sock.ev.on('connection.update', (update) => {
            const { connection, lastDisconnect, qr } = update;
            
            if (qr) {
                qrcode.generate(qr, { small: true });
                console.log('📱 Scan QR code di atas dengan WhatsApp!');
            }

            if (connection === 'close') {
                const shouldReconnect = lastDisconnect.error?.output?.statusCode !== DisconnectReason.loggedOut;
                console.log('Connection closed due to ', lastDisconnect.error, ', reconnecting ', shouldReconnect);
                if (shouldReconnect) {
                    this.init();
                }
            } else if (connection === 'open') {
                console.log('🤖 Bot WhatsApp LOGIN PPIT berhasil terhubung!');
                this.startReminderScheduler();
            }
        });

        this.sock.ev.on('creds.update', saveCreds);
        this.sock.ev.on('messages.upsert', this.handleIncomingMessage.bind(this));
    }

    async handleIncomingMessage({ messages }) {
        const message = messages[0];
        if (!message.message || message.key.remoteJid === 'status@broadcast') return;

        const userPhone = message.key.remoteJid.replace('@s.whatsapp.net', '');
        const messageText = this.extractMessageText(message.message);
        
        if (!messageText) return;

        console.log(`📨 Pesan dari ${userPhone}: ${messageText}`);

        // Cek apakah user adalah admin
        const isAdmin = await getAdminByPhone(userPhone);
        
        if (isAdmin && messageText.startsWith('#')) {
            await handleAdminCommand(this.sock, userPhone, messageText, this.userSessions);
        } else {
            await handleUserMessage(this.sock, userPhone, messageText, this.userSessions);
        }
    }

    extractMessageText(message) {
        if (message.conversation) return message.conversation;
        if (message.extendedTextMessage) return message.extendedTextMessage.text;
        if (message.imageMessage) return message.imageMessage.caption;
        return null;
    }

    startReminderScheduler() {
        // Jalankan setiap menit untuk cek pengingat
        cron.schedule('* * * * *', async () => {
            await sendReminder(this.sock);
        });
        console.log('⏰ Scheduler pengingat berjalan...');
    }
}

// Start bot
new LoginPpitBot();
