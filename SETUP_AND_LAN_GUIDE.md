# ALTHAF FOOD COURT — Local LAN System Setup & Operations Guide

## 1. Folder Structure

- **Output Android APKs**: `C:\Users\Admin\.gemini\antigravity\scratch\Althaf-Food-Court-Local\apks\`
  - `AlthafFoodCourt-Waiter.apk` (Application ID: `com.althaffoodcourt.waiter`)
  - `AlthafFoodCourt-Chef.apk` (Application ID: `com.althaffoodcourt.chef`)
- **Native Waiter Android Source (Kotlin + Jetpack Compose + CameraX QR)**: `C:\Users\Admin\.gemini\antigravity\scratch\Althaf-Food-Court-Local\waiter-android\`
- **Native Chef Android Source (Kotlin + Jetpack Compose)**: `C:\Users\Admin\.gemini\antigravity\scratch\Althaf-Food-Court-Local\chef\`
- **LAN Server Launcher**: `C:\Users\Admin\.gemini\antigravity\scratch\Althaf-Food-Court-Local\start-local-server.ps1`
- **Central Shared Backend API**: `C:\Users\Admin\.gemini\antigravity\scratch\Althaf Food Court EXE\Original Project Copy\backend\`
- **Existing Windows Admin EXE (Preserved Unchanged)**: `C:\Users\Admin\AppData\Local\Programs\ALTHAF FOOD COURT\ALTHAF FOOD COURT.exe`

---

## 2. Database & Backend Updates (Same Single MongoDB Atlas Database)

### Schema Additions (`Order.js` & `TableAssignment.js`)
- `orders.submittedAt` (`Date`) — exact server UTC timestamp when Waiter submitted the order (`NEW`)
- `orders.adminReceivedAt` (`Date`) — exact server UTC timestamp when Admin viewed/acknowledged/processed the order
- `orders.acceptedAt` / `kitchenSentAt` (`Date`) — set when Admin confirms (`ACCEPTED`)
- `orders.chefReceivedAt` (`Date`) — exact server UTC timestamp when Chef APK receives or fetches the confirmed order
- `orders.items[].kitchenReadyAt` (`Date`) — set when Chef marks that item `READY`
- `orders.items[].servedAt` (`Date`) — set when Waiter marks that item `SERVED`
- Compound indexes added: `{ assignedWaiter: 1, orderStatus: 1, createdAt: -1 }`, `{ orderStatus: 1, acceptedAt: 1 }`
- `table_assignments.assignmentType`: added `'MANUAL_SELECT'` alongside `'QR_SCAN'` and `'ADMIN_REASSIGN'`

### Key Workflow & Security Changes
1. **Waiter Orders Start as `NEW`**: Waiter orders no longer bypass Admin confirmation. Admin EXE receives them immediately and chooses **Accept** (`ACCEPTED`) or **Reject** (`REJECTED`).
2. **Strict Chef Isolation (`sanitizeOrderForKitchen`)**: Whitelisted kitchen payload returns ONLY Waiter Name, Waiter ID, `#orderCode`, `items[].productName`, `items[].quantity`, statuses, and timer timestamps. Table numbers, customer names/mobiles, item/order prices, discounts, taxes, payment methods/status, and internal product codes are NEVER exposed to Chef.
3. **Real-Time Multi-Process Sync**: Running `start-local-server.ps1` on port `5000` (`HOST=0.0.0.0`) lets all restaurant Android devices connect over LAN Wi-Fi while the existing Windows Admin EXE automatically connects on `127.0.0.1:5080` to the same MongoDB Atlas database and synchronizes both ways via MongoDB Change Streams (`orderWatcherService.js`) + Socket.IO.

---

## 3. Starting the Restaurant PC System

1. **Allow LAN Port 5000 in Windows Firewall (one-time, Administrator PowerShell)**:
   ```powershell
   New-NetFirewallRule -DisplayName "Althaf Food Court Backend 5000" -Direction Inbound -Protocol TCP -LocalPort 5000 -Action Allow
   ```
2. **Start the Central LAN Server**:
   Right-click `start-local-server.ps1` -> **Run with PowerShell** (keep this window open during service).
   Verify it prints:
   - `Listening on: http://0.0.0.0:5000`
   - `Android APK Server URL: http://<YOUR_PC_LAN_IP>:5000`
3. **Launch Existing Windows Admin EXE**:
   Open **ALTHAF FOOD COURT** desktop app normally.

---

## 4. Installing & Configuring the Android APKs

### Install via USB (`adb`) or Direct Copy
- Copy `apks\AlthafFoodCourt-Waiter.apk` to Waiter phones and install.
- Copy `apks\AlthafFoodCourt-Chef.apk` to Kitchen/Chef phone or tablet and install.
- Or install via ADB:
  ```powershell
  adb install -r "C:\Users\Admin\.gemini\antigravity\scratch\Althaf-Food-Court-Local\apks\AlthafFoodCourt-Waiter.apk"
  adb install -r "C:\Users\Admin\.gemini\antigravity\scratch\Althaf-Food-Court-Local\apks\AlthafFoodCourt-Chef.apk"
  ```

### Configure LAN IP & Sign In
1. Connect Android phones to the same Wi-Fi router as the Admin PC.
2. Both apps default to `http://192.168.1.9:5000`.
3. If your PC's Wi-Fi IP changes, tap the **Server pill / gear icon** in the top-right of the Login screen, enter `http://<PC_LAN_IP>:5000`, tap **Test Connection (/api/health)** to confirm green `DB Connected`, then **Save & Connect**.
4. Log in with the Waiter / Chef credentials configured in Admin Panel (or `%APPDATA%\ALTHAF FOOD COURT\.env` for seeded accounts).
