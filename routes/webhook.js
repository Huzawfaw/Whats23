const express = require('express');
const router = express.Router();
const { handleIncoming } = require('../bot');

const VERIFY_TOKEN = process.env.WHATSAPP_VERIFY_TOKEN || 'vcure_webhook_token_2024';

// Webhook verification (GET)
router.get('/', (req, res) => {
  const mode = req.query['hub.mode'];
  const token = req.query['hub.verify_token'];
  const challenge = req.query['hub.challenge'];

  if (mode === 'subscribe' && token === VERIFY_TOKEN) {
    console.log('✅ Webhook verified');
    res.status(200).send(challenge);
  } else {
    console.log('❌ Webhook verification failed');
    res.sendStatus(403);
  }
});

// Incoming messages (POST)
router.post('/', async (req, res) => {
  res.sendStatus(200); // Always respond 200 quickly

  try {
    const body = req.body;
    if (body.object !== 'whatsapp_business_account') return;

    for (const entry of body.entry || []) {
      for (const change of entry.changes || []) {
        const value = change.value;
        if (!value?.messages) continue;

        for (const message of value.messages) {
          const phone = message.from;
          const waMessageId = message.id;

          // Extract contact name
          const contacts = value.contacts || [];
          const contact = contacts.find(c => c.wa_id === phone);
          const contactName = contact?.profile?.name || null;

          // Extract text
          let text = '';
          if (message.type === 'text') {
            text = message.text?.body || '';
          } else if (message.type === 'interactive') {
            const interactive = message.interactive;
            if (interactive?.type === 'button_reply') {
              text = interactive.button_reply?.title || '';
            } else if (interactive?.type === 'list_reply') {
              text = interactive.list_reply?.title || '';
            }
          } else {
            text = `[${message.type} message]`;
          }

          if (text) {
            await handleIncoming(phone, text, contactName, waMessageId);
          }
        }
      }
    }
  } catch (err) {
    console.error('Webhook processing error:', err);
  }
});

module.exports = router;
