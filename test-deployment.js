#!/usr/bin/env node

// Simple deployment verification script
const http = require('http');
const https = require('https');

const args = process.argv.slice(2);
const baseUrl = args[0] || 'http://localhost:3000';

console.log(`🧪 Testing deployment at: ${baseUrl}`);

const client = baseUrl.startsWith('https') ? https : http;

function testEndpoint(path, description) {
    return new Promise((resolve) => {
        const url = `${baseUrl}${path}`;
        console.log(`Testing ${description}: ${url}`);
        
        const req = client.get(url, (res) => {
            const status = res.statusCode;
            console.log(`  ✅ ${description}: ${status} ${res.statusMessage}`);
            resolve({ path, status, success: status < 400 });
        });
        
        req.on('error', (error) => {
            console.log(`  ❌ ${description}: ${error.message}`);
            resolve({ path, status: 0, success: false, error: error.message });
        });
        
        req.setTimeout(10000, () => {
            console.log(`  ⏰ ${description}: Timeout`);
            req.destroy();
            resolve({ path, status: 0, success: false, error: 'Timeout' });
        });
    });
}

async function runTests() {
    const tests = [
        { path: '/health', desc: 'Health Check' },
        { path: '/', desc: 'Dashboard' },
        { path: '/report', desc: 'Reports' },
        { path: '/docs', desc: 'API Documentation' },
        { path: '/leaderboard', desc: 'Leaderboard API' },
        { path: '/admin/campaigns', desc: 'Campaigns API' }
    ];
    
    const results = [];
    for (const test of tests) {
        const result = await testEndpoint(test.path, test.desc);
        results.push(result);
        await new Promise(resolve => setTimeout(resolve, 500)); // Wait between tests
    }
    
    console.log('\n📊 Test Summary:');
    const successful = results.filter(r => r.success).length;
    const total = results.length;
    
    results.forEach(result => {
        const icon = result.success ? '✅' : '❌';
        console.log(`  ${icon} ${result.path} - ${result.status || 'Failed'}`);
        if (result.error) {
            console.log(`     Error: ${result.error}`);
        }
    });
    
    console.log(`\n🎯 Results: ${successful}/${total} tests passed`);
    
    if (successful === total) {
        console.log('🎉 All tests passed! Deployment looks good.');
        process.exit(0);
    } else {
        console.log('⚠️  Some tests failed. Check the logs above.');
        process.exit(1);
    }
}

runTests().catch(error => {
    console.error('❌ Test script error:', error);
    process.exit(1);
});
