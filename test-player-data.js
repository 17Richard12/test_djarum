// Test script for /player-data endpoint
const axios = require('axios');

async function testPlayerData() {
    const baseURL = 'http://localhost:3000';
    
    console.log('🧪 Testing /player-data endpoint...\n');
    
    // Test 1: Correct way - JSON body
    try {
        console.log('✅ Test 1: Sending playerPhone in JSON body (CORRECT WAY)');
        const response = await axios.post(`${baseURL}/player-data`, {
            playerPhone: '08111111111'
        }, {
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        console.log('Response:', response.data);
        console.log('Status:', response.status);
        
    } catch (error) {
        if (error.response) {
            console.log('Error Response:', error.response.data);
            console.log('Status:', error.response.status);
        } else {
            console.log('Network Error:', error.message);
        }
    }
    
    console.log('\n' + '='.repeat(50) + '\n');
    
    // Test 2: Wrong way - Header (should still work as fallback)
    try {
        console.log('⚠️ Test 2: Sending playerPhone in headers (WRONG WAY - Fallback)');
        const response = await axios.post(`${baseURL}/player-data`, {}, {
            headers: {
                'playerphone': '08111111111'
            }
        });
        
        console.log('Response:', response.data);
        console.log('Status:', response.status);
        
    } catch (error) {
        if (error.response) {
            console.log('Error Response:', error.response.data);
            console.log('Status:', error.response.status);
        } else {
            console.log('Network Error:', error.message);
        }
    }
    
    console.log('\n' + '='.repeat(50) + '\n');
    
    // Test 3: No data at all
    try {
        console.log('❌ Test 3: Sending no playerPhone (should fail)');
        const response = await axios.post(`${baseURL}/player-data`, {}, {
            headers: {
                'Content-Type': 'application/json'
            }
        });
        
        console.log('Response:', response.data);
        console.log('Status:', response.status);
        
    } catch (error) {
        if (error.response) {
            console.log('Expected Error Response:', error.response.data);
            console.log('Status:', error.response.status);
        } else {
            console.log('Network Error:', error.message);
        }
    }
}

// Check if axios is available
try {
    require('axios');
    testPlayerData();
} catch (err) {
    console.log('❌ axios not found. Install with: npm install axios');
    console.log('Or test manually with curl:');
    console.log('curl -X POST http://localhost:3000/player-data -H "Content-Type: application/json" -d "{\\"playerPhone\\":\\"08111111111\\"}"');
}
