# Djarum Game API - Deployment Guide

## Pre-deployment Checklist

1. ✅ Fixed hardcoded localhost URLs in HTML files
2. ✅ Added dynamic API URL configuration for http://api-game.zona-ai.web.id/
3. ✅ Added production CORS settings
4. ✅ Added static file serving
5. ✅ Added hosting-ready package.json

## Your Production Domain Configuration

**Production URL:** `http://api-game.zona-ai.web.id/`

### Environment Variables to Set:

```
NODE_ENV=production
FRONTEND_URL=http://api-game.zona-ai.web.id
FIREBASE_SERVICE_ACCOUNT_KEY={"type":"service_account","project_id":"your-project-id",...}
```

## Testing After Deployment

1. **Check API Health:** Visit `http://api-game.zona-ai.web.id/health`
2. **Check Dashboard:** Visit `http://api-game.zona-ai.web.id/` or `http://api-game.zona-ai.web.id/dashboard`
3. **Check Reports:** Visit `http://api-game.zona-ai.web.id/report`
4. **Check API Docs:** Visit `http://api-game.zona-ai.web.id/docs`

## Common 503 Error Fixes

1. **Ensure NODE_ENV is set to "production"**
2. **Verify FIREBASE_SERVICE_ACCOUNT_KEY is properly set**
3. **Check hosting provider logs for specific errors**
4. **Verify all dependencies are in package.json**
5. **Ensure port is read from process.env.PORT**

## Local Testing

```bash
npm install
npm start
```

Then visit:
- http://localhost:3000 (Dashboard)
- http://localhost:3000/report (Reports)
- http://localhost:3000/docs (API Documentation)
- http://localhost:3000/health (Health Check)
