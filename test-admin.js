// Test script for admin functionality
const baseURL = 'http://localhost:3000';

async function testAdmin() {
    console.log('🧪 Testing Admin Functionality...\n');
    
    try {
        // Test 1: Get all players
        console.log('1. Testing GET /admin/players...');
        const playersResponse = await fetch(`${baseURL}/admin/players`);
        const players = await playersResponse.json();
        console.log(`✅ Found ${players.length} players`);
        
        if (players.length > 0) {
            const testPlayer = players[0];
            console.log(`   Test player: ${testPlayer.name} (${testPlayer.phone})`);
            
            // Test 2: Get player details
            console.log('\n2. Testing GET /admin/player-details...');
            const detailsResponse = await fetch(`${baseURL}/admin/player-details/${testPlayer.playerId}`);
            const details = await detailsResponse.json();
            console.log(`✅ Player details: ${details.name}, Games: ${details.gameplayCount}`);
            
            // Test 3: Try to ban the player
            console.log('\n3. Testing POST /admin/ban-player...');
            const banResponse = await fetch(`${baseURL}/admin/ban-player`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    playerId: testPlayer.playerId,
                    reason: 'Test ban - automated testing'
                })
            });
            
            if (banResponse.ok) {
                console.log('✅ Player banned successfully');
                
                // Test 4: Try to submit score with banned player
                console.log('\n4. Testing banned player score submission...');
                const submitResponse = await fetch(`${baseURL}/submit-data`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        phone: testPlayer.phone,
                        score: 1000,
                        playTimeSeconds: 60
                    })
                });
                
                const submitResult = await submitResponse.json();
                if (submitResult.code === 'PLAYER_BANNED') {
                    console.log('✅ Banned player correctly blocked from playing');
                } else {
                    console.log('❌ Banned player was not blocked');
                }
                
                // Test 5: Unban the player
                console.log('\n5. Testing POST /admin/unban-player...');
                const unbanResponse = await fetch(`${baseURL}/admin/unban-player`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        playerId: testPlayer.playerId
                    })
                });
                
                if (unbanResponse.ok) {
                    console.log('✅ Player unbanned successfully');
                } else {
                    console.log('❌ Failed to unban player');
                }
                
            } else {
                console.log('❌ Failed to ban player');
            }
            
            // Test 6: Set winner
            console.log('\n6. Testing POST /admin/set-winner...');
            const winnerResponse = await fetch(`${baseURL}/admin/set-winner`, {
                method: 'POST',
                headers: { 'Content-Type': 'application/json' },
                body: JSON.stringify({
                    playerId: testPlayer.playerId,
                    rank: 1,
                    prize: 'Test Prize - iPhone 15 Pro',
                    period: '2025-W29'
                })
            });
            
            if (winnerResponse.ok) {
                console.log('✅ Winner set successfully');
                
                // Test 7: Get winners
                console.log('\n7. Testing GET /admin/winners...');
                const winnersResponse = await fetch(`${baseURL}/admin/winners`);
                const winners = await winnersResponse.json();
                console.log(`✅ Found ${winners.length} winners`);
                
                // Test 8: Remove winner
                console.log('\n8. Testing POST /admin/remove-winner...');
                const removeWinnerResponse = await fetch(`${baseURL}/admin/remove-winner`, {
                    method: 'POST',
                    headers: { 'Content-Type': 'application/json' },
                    body: JSON.stringify({
                        playerId: testPlayer.playerId
                    })
                });
                
                if (removeWinnerResponse.ok) {
                    console.log('✅ Winner removed successfully');
                } else {
                    console.log('❌ Failed to remove winner');
                }
                
            } else {
                console.log('❌ Failed to set winner');
            }
        }
        
        // Test 9: Get banned players
        console.log('\n9. Testing GET /admin/banned-players...');
        const bannedResponse = await fetch(`${baseURL}/admin/banned-players`);
        const bannedPlayers = await bannedResponse.json();
        console.log(`✅ Found ${bannedPlayers.length} banned players`);
        
        console.log('\n🎉 All admin tests completed!');
        
    } catch (error) {
        console.error('❌ Test failed:', error.message);
    }
}

testAdmin();
