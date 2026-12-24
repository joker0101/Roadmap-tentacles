$ErrorActionPreference = 'Stop'
. (Join-Path $PSScriptRoot 'common.ps1')

Enter-ProjectRoot
Write-Title 'Tentacles - запуск локального сервера совместной работы'

if (Has-NonAscii $script:ProjectRoot) {
    Write-WarnLine ('В пути к папке есть русские буквы: ' + $script:ProjectRoot)
    Write-Host '  Обычно современный Docker Desktop работает с таким путём нормально,' -ForegroundColor DarkGray
    Write-Host '  но если появится ошибка про "mount", перенесите папку в C:\Tentacles.' -ForegroundColor DarkGray
    Write-Host ''
}

$envMap = Initialize-EnvFile

$diskRoot = [System.IO.Path]::GetPathRoot($script:ProjectRoot)
if ($diskRoot) {
    $drive = Get-PSDrive -Name ($diskRoot.Substring(0, 1)) -ErrorAction SilentlyContinue
    if ($drive -and ($null -ne $drive.Free) -and ($drive.Free -lt 3GB)) {
        $freeGb = [Math]::Round($drive.Free / 1GB, 1)
        Write-WarnLine ('На диске ' + $diskRoot + ' осталось мало места (' + $freeGb + ' ГБ). Для первой сборки Docker желательно минимум 4-5 ГБ.')
    }
}

$requiredFiles = @('package.json', 'Dockerfile', 'compose.yaml', 'deploy\nginx.conf', 'server\realtime.mjs', 'drizzle\0000_board_workspace.sql')
foreach ($rel in $requiredFiles) {
    $full = Join-Path $script:ProjectRoot $rel
    if (-not (Test-Path -LiteralPath $full)) {
        Write-ErrLine ('Не найден обязательный файл проекта: ' + $rel)
        Write-Host '  Похоже, архив распакован не полностью. Скачайте и распакуйте архив целиком в отдельную папку.' -ForegroundColor Yellow
        exit 1
    }
}

Write-Step 'Проверяю Docker Desktop...'
if (-not (Assert-DockerReady -AutoStartDesktop)) {
    exit 1
}
Write-Ok 'Docker Desktop запущен и готов к работе.'

$attachmentsDir = Join-Path $script:ProjectRoot 'data\attachments'
if (-not (Test-Path -LiteralPath $attachmentsDir)) {
    New-Item -ItemType Directory -Path $attachmentsDir -Force | Out-Null
}
$logsDir = Join-Path $script:ProjectRoot 'data\logs'
if (-not (Test-Path -LiteralPath $logsDir)) {
    New-Item -ItemType Directory -Path $logsDir -Force | Out-Null
}
$lastLogPath = Join-Path $logsDir 'last-start.log'

# Clean up failed containers from a previous attempt first.
$cleanDown = Invoke-NativeCapture 'docker' @('compose', '--env-file', '.env.docker', 'down', '--remove-orphans', '-t', '6')
if ($cleanDown.ExitCode -ne 0) {
    Write-WarnLine 'Не удалось очистить контейнеры от прошлого запуска; продолжаю, но при проблемах запустите reset.bat.'
}

$dbVolumeExists = Test-DatabaseVolumeExists
if ($dbVolumeExists) {
    Write-Step 'Проверяю, что пароль базы подходит к уже существующему тому...'
    $env:COMPOSE_BAKE = 'false'
    $passwordCheck = Invoke-NativeCapture 'docker' @('compose', '--env-file', '.env.docker', 'run', '--rm', '-e', 'PGPASSWORD=' + [string]$envMap['POSTGRES_PASSWORD'], 'db', 'sh', '-c', 'pg_isready -U tentacles -d tentacles -h db')
    if ($passwordCheck.ExitCode -ne 0) {
        Write-Host ''
        Write-WarnLine 'Том базы данных уже существует, но сохранённый пароль не подходит (скорее всего, остался от другого варианта архива/запуска).'
        Write-Host '  Если это первый запуск, достаточно сбросить старую базу - карты в ней пока пустые. Вложения в папке data\attachments останутся.' -ForegroundColor Yellow
        Write-Host ''
        $reset = Confirm-YesNo 'Сбросить старую базу данных и создать её заново?'
        if ($reset) {
            if (-not (Remove-DatabaseVolume)) { exit 1 }
        } else {
            Write-Host ''
            Write-WarnLine 'Сброс отменён. Если нужны старые карты из другой версии, вручную подставьте старый POSTGRES_PASSWORD из того старого файла .env.docker в текущий .env.docker.'
            exit 1
        }
    } else {
        Write-Ok 'Пароль к базе совпадает с сохранённым.'
    }
}

$port = Resolve-AvailablePort $envMap
$bind = [string]$envMap['HOST_BIND']
$healthHost = $bind
if (-not $healthHost -or $healthHost -eq '0.0.0.0' -or $healthHost -eq 'localhost') {
    $healthHost = '127.0.0.1'
}
$healthUrl = 'http://' + $healthHost + ':' + $port + '/api/health'
$browserUrl = Get-BrowserUrl $envMap
$setupCode = [string]$envMap['WORKSPACE_SETUP_CODE']

Write-Step 'Собираю и запускаю контейнеры (первый раз это занимает 2-6 минут, нужен интернет)...'
Write-Host '  Не закрывайте это окно, пока не появится адрес http://localhost:...' -ForegroundColor DarkGray
Write-Host ''

$env:COMPOSE_BAKE = 'false'
$prevPref = $ErrorActionPreference
$ErrorActionPreference = 'Continue'
$global:LASTEXITCODE = 0
& docker compose --env-file .env.docker up -d --build
$composeExit = $LASTEXITCODE
$ErrorActionPreference = $prevPref

$psInfo = Invoke-NativeCapture 'docker' @('compose', '--env-file', '.env.docker', 'ps', '-a')
$logsInfo = Invoke-NativeCapture 'docker' @('compose', '--env-file', '.env.docker', 'logs', '--tail=40', 'migrate', 'db', 'app', 'realtime', 'gateway')
try {
    $diagText = @(
        ('Timestamp: ' + (Get-Date -Format 's'))
        ('ProjectRoot: ' + $script:ProjectRoot)
        ('ComposeExit: ' + $composeExit)
        ('DbVolumeExists: ' + $dbVolumeExists)
        ('BrowserUrl: ' + $browserUrl)
        '--- ps -a ---'
        $psInfo.Output
        '--- logs ---'
        $logsInfo.Output
    ) -join "`r`n"
    [System.IO.File]::WriteAllText($lastLogPath, $diagText, (New-Object System.Text.UTF8Encoding($false)))
} catch {}

if ($composeExit -ne 0) {
    Write-Host ''
    Write-ErrLine 'Не удалось собрать или запустить контейнеры.'
    Write-Host ''
    if ($psInfo.Output) {
        Write-Host 'Состояние контейнеров:' -ForegroundColor Yellow
        Write-Host $psInfo.Output -ForegroundColor DarkGray
        Write-Host ''
    }
    if ($logsInfo.Output) {
        Write-Host 'Последние сообщения контейнеров:' -ForegroundColor Yellow
        Write-Host $logsInfo.Output -ForegroundColor DarkGray
        Write-Host ''
    }
    Write-Host 'Частые причины:' -ForegroundColor Yellow
    Write-Host '  - Нет интернета или Docker Hub недоступен (для первой сборки нужен интернет).'
    Write-Host '  - Закончилось место на диске (желательно минимум 4-5 ГБ свободных).'
    Write-Host '  - Если пишет "password authentication failed", запустите reset.bat (сбрасывает старую базу).'
    if (Has-NonAscii $script:ProjectRoot) {
        Write-Host '  - Ошибка "mount" из-за русских букв в пути: перенесите папку в C:\Tentacles.'
    }
    Write-Host '  - Попробуйте перезапустить Docker Desktop и снова открыть start.bat.'
    Write-Host ('  - Полный журнал запуска сохранён в: ' + $lastLogPath) -ForegroundColor Cyan
    Write-Host '  - Подробное описание ошибок есть в файле ИНСТРУКЦИЯ.txt.'
    exit 1
}

if ((Detect-MigratePasswordMismatch) -and $dbVolumeExists) {
    Write-Host ''
    Write-WarnLine 'Сервис миграций сообщил об ошибке авторизации в PostgreSQL.'
    Write-Host '  Это значит, что в томе базы остался старый пароль от предыдущего запуска.' -ForegroundColor Yellow
    $reset = Confirm-YesNo 'Сбросить старую базу и пересоздать контейнеры заново?'
    if ($reset -and (Remove-DatabaseVolume)) {
        Write-Step 'Перезапускаю контейнеры с чистой базой...'
        $env:COMPOSE_BAKE = 'false'
        $ErrorActionPreference = 'Continue'
        & docker compose --env-file .env.docker up -d --build
        $composeExit = $LASTEXITCODE
        $ErrorActionPreference = $prevPref
        if ($composeExit -ne 0) {
            Write-ErrLine 'После сброса базы снова не удалось поднять контейнеры. Смотрите ' $lastLogPath
            exit 1
        }
    } else {
        Write-ErrLine 'Без согласованного пароля продолжить нельзя.'
        exit 1
    }
}

Write-Host ''
Write-Step 'Жду, когда сервер полностью проснётся и проверит базу данных...'
$ready = $false
$startedAt = Get-Date
while (((Get-Date) - $startedAt).TotalSeconds -lt 90) {
    if (Test-HealthEndpoint $healthUrl) {
        $ready = $true
        break
    }
    Start-Sleep -Seconds 2
}

if (-not $ready) {
    Write-WarnLine 'Контейнеры запустились, но сайт ещё не ответил по адресу проверки.'
    if ($psInfo.Output) {
        Write-Host $psInfo.Output -ForegroundColor DarkGray
    }
    if ($logsInfo.Output) {
        Write-Host $logsInfo.Output -ForegroundColor DarkGray
    }
    Write-Host ('Попробуйте через 15 секунд открыть в браузере: ' + $browserUrl) -ForegroundColor Yellow
    exit 1
}

Write-Host ''
Write-Host '============================================================' -ForegroundColor Green
Write-Host '  ГОТОВО! СЕРВЕР ЗАПУЩЕН И РАБОТАЕТ' -ForegroundColor Green
Write-Host '============================================================' -ForegroundColor Green
Write-Host ''
Write-Host ('  Откройте в браузере:   ' + $browserUrl) -ForegroundColor Cyan
if ($envMap.Contains('BOARD_PUBLIC_URL') -and $envMap['BOARD_PUBLIC_URL']) {
    Write-Host ('  Адрес для друзей:      ' + $envMap['BOARD_PUBLIC_URL']) -ForegroundColor Cyan
}
if ($setupCode) {
    Write-Host ('  Код доступа владельца: ' + $setupCode) -ForegroundColor Yellow
    try {
        Set-Clipboard -Value $setupCode
        Write-Host '  (Код уже скопирован в буфер обмена - можно нажать Ctrl+V!)' -ForegroundColor DarkGreen
    } catch {
        # Clipboard is optional on restricted Windows sessions.
    }
    Write-Host ''
    Write-Host '  ВАЖНО: этот код НЕ отправляйте друзьям!' -ForegroundColor DarkYellow
    Write-Host '  Как войти: кнопка «Войти» справа вверху -> «Я владелец» -> вставьте код.' -ForegroundColor Gray
    Write-Host '  Потом в «Мой кабинет -> Вход и пароль» задайте логин и пароль для других устройств.' -ForegroundColor Gray
    Write-Host '  Друзей приглашайте кнопкой "Пригласить" внутри проекта.' -ForegroundColor DarkGray
}
Write-Host ''
$publicUrl = if ($envMap.Contains('BOARD_PUBLIC_URL')) { [string]$envMap['BOARD_PUBLIC_URL'] } else { '' }
if (-not $publicUrl) {
    Write-WarnLine 'Адрес для друзей не задан. Включите Tailscale Funnel и впишите его в BOARD_PUBLIC_URL (файл .env.docker).'
}
try {
    $keyState = Invoke-RestMethod -Uri ($browserUrl + '/api/board/keys/status') -UseBasicParsing -TimeoutSec 5
    if ($keyState.activated -eq $false) {
        Write-WarnLine 'Шифрование сервера не активировано.'
        Write-Host '  Включить: войдите как владелец -> кабинет -> вкладка «Шифрование» -> «Зашифровать».' -ForegroundColor Gray
        Write-Host '  Без ключа владельца нельзя вернуть доступ тому, кто забыл и пароль, и секретное слово.' -ForegroundColor Gray
    }
} catch {
    # Проверка необязательная: сервер уже запущен.
}
Write-Host ''
$shortcut = New-TentaclesShortcut $browserUrl
if ($shortcut) {
    Write-Ok 'На рабочем столе создан ярлык "ТЕНТАКЛИ" - по нему программу можно открыть снова в любой момент.'
}
Write-Host '  Если закрыли вкладку: ярлык "ТЕНТАКЛИ" на рабочем столе, open.bat в этой папке или адрес ' $browserUrl -ForegroundColor DarkGray
Write-Host '  Остановить сервер (данные НЕ удаляются): stop.bat' -ForegroundColor DarkGray
Write-Host '  Проверить статус и снова увидеть код:   status.bat' -ForegroundColor DarkGray
Write-Host '  Сбросить ТОЛЬКО базу данных (карты в БД): reset.bat' -ForegroundColor DarkGray
Write-Host '  Полный журнал запуска:                 ' $lastLogPath -ForegroundColor DarkGray
Write-Host ''

try {
    try { @('ТЕНТАКЛИ: ' + $browserUrl, 'Код доступа владельца: ' + $setupCode, 'Адрес для друзей: ' + $(if ($publicUrl) { $publicUrl } else { 'укажите BOARD_PUBLIC_URL в .env.docker' }), 'Снова открыть программу: ярлык ТЕНТАКЛИ на рабочем столе или open.bat') | Set-Content -LiteralPath (Join-Path $script:ProjectRoot 'ACCESS.txt') -Encoding UTF8 } catch { }
    Start-Process $browserUrl | Out-Null
} catch {
    Write-Host ('Откройте браузер вручную и перейдите по адресу: ' + $browserUrl) -ForegroundColor Yellow
}
