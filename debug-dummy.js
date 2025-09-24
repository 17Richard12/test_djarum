const admin = require('firebase-admin');
const moment = require('moment');

// --- CONFIGURATION ---
const NUMBER_OF_UNIQUE_PLAYERS = 120;
const TOTAL_SCORE_ENTRIES = 400; 
const NUMBER_OF_CAMPAIGNS = 8;

// Campaign setup: 4 completed weeks (with winners) + 4 upcoming weeks
const TODAY = moment(); 
const FIRST_CAMPAIGN_START = moment().subtract(7, 'weeks');
const LAST_CAMPAIGN_END = moment().add(4, 'weeks');

console.log('Debug: Basic constants loaded');
console.log('TODAY:', TODAY.format());
console.log('FIRST_CAMPAIGN_START:', FIRST_CAMPAIGN_START.format());

// Initialize Firebase Admin SDK
const serviceAccount = require('./serviceAccountKey.json');
admin.initializeApp({
    credential: admin.credential.cert(serviceAccount)
});
const db = admin.firestore();

console.log('Debug: Firebase initialized');

// Test simple function
try {
    const testCampaigns = [];
    let currentStart = FIRST_CAMPAIGN_START.clone();
    
    for (let i = 0; i < NUMBER_OF_CAMPAIGNS; i++) {
        const campaignEnd = currentStart.clone().add(6, 'days').add(23, 'hours').add(59, 'minutes');
        const now = moment();
        
        let status;
        if (i < 4) status = 'completed';
        else if (i === 4) status = 'active';
        else status = 'pending';
        
        testCampaigns.push({
            id: `period-${i + 1}`,
            name: `Period ${i + 1}`,
            startDate: currentStart.toDate(),
            endDate: campaignEnd.toDate(),
            status: status
        });
        
        currentStart.add(1, 'week');
        console.log(`Debug: Generated campaign ${i + 1}`);
    }
    
    console.log('Debug: Successfully generated campaigns');
    console.log('Total campaigns:', testCampaigns.length);
    
} catch (error) {
    console.error('Debug: Error in campaign generation:', error);
}

console.log('Debug: Script completed without crashing');
