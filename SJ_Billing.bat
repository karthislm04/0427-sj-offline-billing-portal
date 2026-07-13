@echo off
echo ===================================================
echo   S J BAGS BILLING PORTAL - LUNCHER  
echo ===================================================
echo.

:: Step 1: Navigate to the project root directory
echo [1/3] Navigating to project workspace...
cd /d "%~dp0"

echo [1/3] Closing any existing portal instance...
set "PROJECT_PATH=%CD%"
powershell -NoProfile -ExecutionPolicy Bypass -Command "$path = '%PROJECT_PATH%'.Replace('\','\\'); Get-CimInstance Win32_Process | Where-Object { $_.Name -in @('electron.exe','node.exe') -and $_.CommandLine -and $_.CommandLine.ToLower().Contains($path.ToLower()) } | ForEach-Object { Stop-Process -Id $_.ProcessId -Force -ErrorAction SilentlyContinue }" >nul 2>&1

:: Step 2: Compile the front-end Angular assets using npx
echo [2/3] Compiling Angular front-end UI components...
echo Please wait, this may take a few moments...
call npx ng build --configuration production

if %ERRORLEVEL% NEQ 0 (
    echo.
    echo [ERROR] Angular build failed. Please check your typescript syntax or dependencies.
    pause
    exit /b %ERRORLEVEL%
)

echo.
echo [SUCCESS] Angular build completed successfully.
echo.

:: Step 3: Launch the Electron desktop application shell
echo [3/3] Initializing Database layers and launching Portal...
echo You can close this command window once the application closes.
echo.

call npm start

echo.
echo Application closed.
echo ===================================================