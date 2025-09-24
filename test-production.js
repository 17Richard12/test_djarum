#!/usr/bin/env node

// Production deployment verification script for api-game.zona-ai.web.id
const http = require('http');
const https = require('https');

const PRODUCTION_URL = 'http://api-game.zona-ai.web.id';

console.log(`🧪 Testing production deployment at: ${PRODUCTION_URL}`);

const client = PRODUCTION_URL.startsWith('https') ? https : http;

function testEndpoint(path, description) {
    return new Promise((resolve) => {
        const url = `${PRODUCTION_URL}${path}`;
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
        
        req.setTimeout(15000, () => {
            console.log(`  ⏰ ${description}: Timeout (15s)`);
            req.destroy();
            resolve({ path, status: 0, success: false, error: 'Timeout' });
        });
    });
}

async function runProductionTests() {
    const tests = [
        { path: '/health', desc: 'Health Check' },
        { path: '/', desc: 'Dashboard' },
        { path: '/report', desc: 'Reports' },
        { path: '/docs', desc: 'API Documentation' },
        { path: '/leaderboard', desc: 'Leaderboard API' },
        { path: '/admin/campaigns', desc: 'Campaigns API' },
        { path: '/api/campaigns/public', desc: 'Public Campaigns API' }
    ];
    
    console.log(`\n🚀 Starting production tests for ${PRODUCTION_URL}...\n`);
    
    const results = [];
    for (const test of tests) {
        const result = await testEndpoint(test.path, test.desc);
        results.push(result);
        await new Promise(resolve => setTimeout(resolve, 1000)); // Wait between tests
    }
    
    console.log('\n📊 Production Test Summary:');
    const successful = results.filter(r => r.success).length;
    const total = results.length;
    
    results.forEach(result => {
        const icon = result.success ? '✅' : '❌';
        console.log(`  ${icon} ${result.path} - ${result.status || 'Failed'}`);
        if (result.error) {
            console.log(`     Error: ${result.error}`);
        }
    });
    
    console.log(`\n🎯 Production Results: ${successful}/${total} tests passed`);
    
    if (successful === total) {
        console.log('🎉 All production tests passed! Your API is live and working!');
        console.log(`\n📱 Access your application at:`);
        console.log(`   • Dashboard: ${PRODUCTION_URL}/`);
        console.log(`   • Reports: ${PRODUCTION_URL}/report`);
        console.log(`   • API Docs: ${PRODUCTION_URL}/docs`);
        console.log(`   • Health Check: ${PRODUCTION_URL}/health`);
        process.exit(0);
    } else {
        console.log('⚠️  Some production tests failed. Check the deployment and logs.');
        process.exit(1);
    }
}

// Also test local if requested
if (process.argv.includes('--local')) {
    console.log('🏠 Also testing local development server...');
    require('./test-deployment.js');
} else {
    runProductionTests().catch(error => {
        console.error('❌ Production test script error:', error);
        process.exit(1);
    });
}
