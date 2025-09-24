// Configuration file for dynamic API URL detection
window.APP_CONFIG = (function() {
    // Auto-detect the API base URL based on current environment
    function getApiBaseUrl() {
        // If running locally
        if (window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1') {
            return 'http://localhost:3000';
        }
        
        // Production domain configuration
        if (window.location.hostname === 'api-game.zona-ai.web.id') {
            return 'https://api-game.zona-ai.web.id';
        }
        
        // If hosted on other domains, try to detect the protocol and use same domain
        const protocol = window.location.protocol;
        const hostname = window.location.hostname;
        
        // For most hosting services, API runs on the same domain
        // Common patterns:
        // - Heroku: https://your-app.herokuapp.com
        // - Railway: https://your-app.railway.app  
        // - Render: https://your-app.onrender.com
        // - Vercel: https://your-app.vercel.app
        // - Netlify: https://your-app.netlify.app
        
        return `${protocol}//${hostname}`;
    }
    
    return {
        API_BASE_URL: getApiBaseUrl(),
        isDevelopment: window.location.hostname === 'localhost' || window.location.hostname === '127.0.0.1',
        isProduction: window.location.hostname !== 'localhost' && window.location.hostname !== '127.0.0.1'
    };
})();

// Log the configuration for debugging
console.log('App Configuration:', window.APP_CONFIG);
