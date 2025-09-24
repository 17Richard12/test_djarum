# 🔧 Fix Summary untuk Error /player-data

## Masalah yang Sudah Diperbaiki:

### 1. ❌ Destructuring Error: `Cannot destructure property 'playerPhone' of 'req.body' as it is undefined`
**Penyebab:** Client mengirim data sebagai header bukan request body

### 2. ❌ Firebase Index Error: `The query requires an index`
**Penyebab:** Query dengan `orderBy` membutuhkan composite index di Firestore

## Perbaikan yang Sudah Dilakukan:

### 1. ✅ Menambahkan URL-encoded Parser
```javascript
app.use(express.urlencoded({ extended: true, limit: '10mb' }));
```

### 2. ✅ Mengganti Query Firebase
**Lama (butuh index):**
```javascript
const scoresQuery = await db.collection('scores')
    .where('playerId', '==', playerId)
    .orderBy('score', 'desc')  // <-- Ini yang menyebabkan butuh composite index
    .limit(1)
    .get();
```

**Baru (tidak butuh index):**
```javascript
const scoresQuery = await db.collection('scores')
    .where('playerId', '==', playerId)
    .get();

// Find highest score manually
if (!scoresQuery.empty) {
    scoresQuery.docs.forEach(doc => {
        const scoreData = doc.data();
        const score = scoreData.score || 0;
        if (score > highestScore) {
            highestScore = score;
        }
    });
}
```

### 3. ✅ Memperbaiki Error Handling
```javascript
// Try to get playerPhone from body first, then from headers as fallback
let playerPhone;

if (req.body && typeof req.body === 'object' && req.body.playerPhone) {
    playerPhone = req.body.playerPhone;
} else if (req.headers.playerphone) {
    // Fallback: get from headers if sent incorrectly as header
    playerPhone = req.headers.playerphone;
    console.log('⚠️ Warning: playerPhone received as header instead of JSON body');
}
```

## 📱 Cara Penggunaan yang Benar:

### ✅ BENAR - Kirim sebagai JSON Body:
```javascript
// JavaScript/Fetch
fetch('http://localhost:3000/player-data', {
    method: 'POST',
    headers: {
        'Content-Type': 'application/json'
    },
    body: JSON.stringify({
        playerPhone: '08111111111'
    })
});
```

```bash
# cURL
curl -X POST http://localhost:3000/player-data \
  -H "Content-Type: application/json" \
  -d '{"playerPhone":"08111111111"}'
```

```csharp
// Unity C#
using UnityEngine;
using UnityEngine.Networking;
using System.Collections;

[System.Serializable]
public class PlayerDataRequest 
{
    public string playerPhone;
}

public IEnumerator GetPlayerData(string phone)
{
    var request = new PlayerDataRequest { playerPhone = phone };
    string json = JsonUtility.ToJson(request);
    
    using (UnityWebRequest webRequest = UnityWebRequest.Post("http://localhost:3000/player-data", json, "application/json"))
    {
        yield return webRequest.SendWebRequest();
        
        if (webRequest.result == UnityWebRequest.Result.Success)
        {
            string responseText = webRequest.downloadHandler.text;
            Debug.Log(responseText);
        }
        else
        {
            Debug.LogError("Error: " + webRequest.error);
        }
    }
}
```

### ❌ SALAH - Jangan kirim sebagai Header:
```javascript
// JANGAN SEPERTI INI
fetch('http://localhost:3000/player-data', {
    method: 'POST',
    headers: {
        'playerphone': '08111111111'  // <-- SALAH!
    }
});
```

## 🔍 Response Format:

### Success (200):
```json
{
  "playerId": "abc123def456",
  "playerData": {
    "name": "John Doe",
    "phone": "081234567890",
    "totalPlays": 25,
    "bestOverallScore": 85000,
    "characterPicks": {
      "character1": 10,
      "character2": 15
    }
  },
  "highestScore": 85000,
  "mostPickedCharacter": "character2"
}
```

### Error (400):
```json
{
  "error": "Player phone number is required. Send as JSON body: {\"playerPhone\": \"123456789\"}",
  "hint": "Make sure Content-Type is application/json"
}
```

### Error (404):
```json
{
  "error": "Player not found with this phone number."
}
```

## 🚀 Testing:

Server sekarang dapat menangani:
1. ✅ Data di request body (cara yang benar)
2. ✅ Data di headers (fallback untuk kompatibilitas)
3. ✅ Query tanpa membutuhkan Firebase composite index
4. ✅ Error handling yang robust

**Status: FIXED** ✅
