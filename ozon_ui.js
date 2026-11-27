"ui";

// ==================== НАСТРОЙКИ ====================
const APP_PACKAGE = "ru.ozon.hire";
const WORK_TYPE   = "Сортировка непрофиль";

// ==================== СОСТОЯНИЕ ====================
var botRunning = false;
var botThread  = null;

// ==================== ИНТЕРФЕЙС ====================
ui.layout(
    <vertical padding="16" bg="#121212">
        <text text="🚀 Ozon Shift Catcher" textSize="22sp" textStyle="bold"
              textColor="#FFFFFF" gravity="center" marginBottom="16"/>

        <text text="📅 Дата смены:" textColor="#CCCCCC" textSize="15sp"/>
        <datePicker id="datePicker" layout_weight="1" marginTop="4"/>

        <text text="🌓 Тип смены:" textColor="#CCCCCC" textSize="15sp" marginTop="12"/>
        <radiogroup id="shiftType" orientation="horizontal" marginTop="6">
            <radio id="rbDay" text="☀️ День (8:00-20:00)" textColor="#FFFFFF"
                   checked="true" layout_weight="1"/>
            <radio id="rbNight" text="🌙 Ночь (20:00-8:00)" textColor="#FFFFFF"
                   layout_weight="1"/>
        </radiogroup>

        <text text="⏱ Интервал проверки (сек):" textColor="#CCCCCC"
              textSize="15sp" marginTop="12"/>
        <input id="interval" text="60" inputType="number"
               textColor="#FFFFFF" bg="#2A2A2A"/>

        <button id="startBtn" text="▶ Запустить бота" textSize="17sp"
                marginTop="18" bg="#005BFF" textColor="#FFFFFF"/>
        <button id="stopBtn" text="■ Остановить" textSize="16sp"
                marginTop="8" bg="#CC3333" textColor="#FFFFFF"
                visibility="gone"/>

        <text id="status" text="Статус: Ожидание" textColor="#FFD700"
              textSize="14sp" marginTop="14" textStyle="bold"/>

        <text text="📋 Лог:" textColor="#CCCCCC" textSize="13sp" marginTop="8"/>
        <scroll layout_weight="1" marginTop="4" bg="#1E1E1E" padding="8">
            <text id="logView" text="" textColor="#AAAAAA" textSize="11sp"/>
        </scroll>
    </vertical>
);

// ==================== ПРОВЕРКА РАЗРЕШЕНИЙ ====================
if (!auto.service) {
    toastLog("Включите Службу специальных возможностей!");
    app.startActivity({ action: "android.settings.ACCESSIBILITY_SETTINGS" });
}

// ==================== ЛОГИРОВАНИЕ ====================
function log(msg) {
    console.log(msg);
    ui.run(() => {
        var time = new Date().toTimeString().substring(0, 8);
        ui.logView.setText("[" + time + "] " + msg + "\n" + ui.logView.text());
    });
}

function setRunningUI(running) {
    ui.run(() => {
        ui.startBtn.setVisibility(running ? android.view.View.GONE : android.view.View.VISIBLE);
        ui.stopBtn.setVisibility(running ? android.view.View.VISIBLE : android.view.View.GONE);
    });
}

// ==================== ПОИСК ДИАПАЗОНА ВРЕМЕНИ ====================
/**
 * Ищет кликабельный узел с текстом "8:00-20:00" или "20:00-8:00".
 * Терпит разные дефисы (-, –, —), пробелы вокруг них и внутри времени.
 */
function findShiftTime(range) {
    var parts = range.split("-");
    if (parts.length !== 2) return null;

    function esc(s) {
        return s.trim().replace(/:/g, "\\s*:\\s*");
    }
    var pattern = esc(parts[0]) + "\\s*[-–—]\\s*" + esc(parts[1]);

    // 1) Регулярка через textMatches — самый надёжный путь
    try {
        var re = new RegExp(pattern);
        var list = textMatches(re).find();
        if (list && list.length > 0) {
            for (var i = 0; i < list.length; i++) {
                var el = list[i];
                try {
                    var b = el.bounds();
                    if (b && b.centerY() > 0) return el;
                } catch (e) {}
            }
            return list[0];
        }
    } catch (e) {
        log("regex fallback: " + e.message);
    }

    // 2) Fallback — нормализованная строка без пробелов
    var normalized = range.replace(/\s/g, "");
    var c1 = textContains(normalized).find();
    if (c1 && c1.length > 0) return c1[0];

    // 3) Fallback — с пробелами вокруг дефиса
    var spaced = parts[0] + " - " + parts[1];
    var c2 = textContains(spaced).find();
    if (c2 && c2.length > 0) return c2[0];

    return null;
}

/**
 * Кликает по узлу или по его ближайшему кликабельному родителю.
 */
function clickSmart(node) {
    if (!node) return false;
    try {
        if (node.clickable()) { node.click(); return true; }
    } catch (e) {}
    // Поднимаемся до 4 уровней вверх
    var cur = node;
    for (var i = 0; i < 4 && cur; i++) {
        try {
            if (cur.clickable()) { cur.click(); return true; }
            cur = cur.parent();
        } catch (e) { break; }
    }
    // Если никто не кликабелен — тап по центру узла
    try {
        var b = node.bounds();
        if (b) {
            click(b.centerX(), b.centerY());
            return true;
        }
    } catch (e) {}
    return false;
}

// ==================== ОБРАБОТЧИКИ КНОПОК ====================
ui.startBtn.on("click", () => {
    var day     = ui.datePicker.getDayOfMonth();
    var month   = ui.datePicker.getMonth() + 1;
    var night   = ui.rbNight.checked;

    var targetTime  = night ? "20:00-8:00" : "8:00-20:00";
    var shiftLabel  = night ? "Ночь" : "День";
    var targetDate  = day.toString();
    var intervalSec = parseInt(ui.interval.text()) || 60;

    ui.status.setText("Статус: Поиск " + shiftLabel + " (" + targetTime + ") на " + day + "." + month);
    setRunningUI(true);

    botRunning = true;
    botThread = threads.start(() => {
        runBot(targetDate, targetTime, shiftLabel, intervalSec * 1000);
    });
});

ui.stopBtn.on("click", () => {
    botRunning = false;
    if (botThread) {
        try { botThread.interrupt(); } catch (e) {}
    }
    ui.status.setText("Статус: Остановлен вручную");
    setRunningUI(false);
    log("🛑 Остановлено пользователем");
});

// ==================== ОСНОВНАЯ ЛОГИКА ====================
function runBot(targetDate, targetTime, shiftLabel, interval) {
    log("🚀 Старт. " + shiftLabel + " (" + targetTime + "), дата: " + targetDate);

    app.launch(APP_PACKAGE);
    sleep(3000);

    while (botRunning) {
        try {
            log("🔄 Сканируем экран...");

            // 1. Тип работ
            if (textContains(WORK_TYPE).exists()) {
                textContains(WORK_TYPE).findOne().click();
                log("✅ Нашли '" + WORK_TYPE + "'");
                sleep(2000);
            } else {
                log("❌ Не нашли '" + WORK_TYPE + "', скроллим...");
                swipe(device.width / 2, device.height * 0.8,
                      device.width / 2, device.height * 0.3, 500);
                sleep(2000);
                continue;
            }

            // 2. Дата
            if (!textContains(targetDate).exists()) {
                log("⚠️ Дата " + targetDate + " недоступна. Ждем...");
                back();
                sleep(interval);
                continue;
            }
            textContains(targetDate).findOne().click();
            log("📅 Дата выбрана");
            sleep(2000);

            // 3. Время (день/ночь) — полный диапазон
            var timeNode = findShiftTime(targetTime);
            if (!timeNode) {
                log("⚠️ Смена " + targetTime + " недоступна. Ждем...");
                back();
                sleep(interval);
                continue;
            }
            clickSmart(timeNode);
            log("⏰ Выбрано: " + targetTime);
            sleep(2000);

            // 4. Бронирование
            if (textContains("Записаться").exists()) {
                textContains("Записаться").findOne().click();
                log("🎉 УСПЕХ! Смена забронирована.");
                ui.run(() => ui.status.setText("✅ Смена взята: " + shiftLabel + " " + targetDate));
                botRunning = false;
                setRunningUI(false);
                break;
            } else {
                log("❌ Кнопки 'Записаться' нет. Ждем...");
                back();
                sleep(interval);
            }

        } catch (e) {
            log("⚠️ Ошибка: " + e.message);
            sleep(5000);
        }
    }

    log("🛑 Работа завершена.");
}

// ==================== ЗАЩИТА ОТ СЛУЧАЙНОГО ВЫХОДА ====================
ui.emitter.on("back_pressed", (e) => {
    if (botRunning) {
        toastLog("Бот работает! Нажмите 'Остановить' сначала.");
        e.consumed = true;
    }
});
