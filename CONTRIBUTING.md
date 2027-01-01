# Contributing / Как помочь проекту

Спасибо, что хочешь помочь! / Thanks for helping!

## С чего начать / Where to start
- Проще всего помочь рассказом: что не получилось при установке и чего не хватает. Для этого есть [готовые формы](https://github.com/pandich93/ai-trading-lab/issues/new/choose).
  The easiest help is a report: what went wrong during installation and what is missing. There are [forms for that](https://github.com/pandich93/ai-trading-lab/issues/new/choose).
- Небольшие задачи для первого pull request: новый индикатор в `library/`, перевод в `public/i18n-dict.js` (английский, узбекский), неясное место в README. Задачи с пометкой [good first issue](https://github.com/pandich93/ai-trading-lab/labels/good%20first%20issue) тоже подходят.
  Good first pull requests: a new indicator in `library/`, a translation in `public/i18n-dict.js` (English, Uzbek), an unclear place in the README, or anything labelled [good first issue](https://github.com/pandich93/ai-trading-lab/labels/good%20first%20issue).
- Крупное изменение сначала обсуди в issue, чтобы не делать лишнюю работу. / Please discuss a big change in an issue first.
- Об уязвимости пиши не в issue, а по [SECURITY.md](SECURITY.md). В общении действует [кодекс поведения](CODE_OF_CONDUCT.md).
  Report a vulnerability as [SECURITY.md](SECURITY.md) says, not in an issue. The [code of conduct](CODE_OF_CONDUCT.md) applies everywhere in the project.

## Правила / Rules
- Лицензия AGPL-3.0: отправляя pull request, ты соглашаешься, что твой вклад распространяется под AGPL-3.0.
  By submitting a PR you agree your contribution is licensed under AGPL-3.0.
- **Не присылай код чужих платных или закрытых индикаторов и советников** (декомпиляцию, «клоны» Market-продуктов, скрипты с закрытым исходником TradingView). Только собственный код или код с совместимой открытой лицензией.
  **Do not submit code from paid or closed-source indicators/EAs** (decompiled code, clones of marketplace products, closed TradingView scripts). Only your own code or code under a compatible open license.
- Никаких ключей, токенов, номеров счетов в коммитах. / No keys, tokens or account numbers in commits.

## Разработка / Development
```bash
npm install
MOCK=1 npm start        # синтетические данные / synthetic data, no MT5/Binance needed
```
- Сервер — `server.mjs` (Node 18+, без сборки). Фронтенд — `public/*.js` (vanilla JS, без сборщика).
- Новый встроенный индикатор: файл `library/<name>.pine` с шапкой
  ```
  // @name Название
  // @category Тренд | Волатильность | Осцилляторы | Объём | Уровни | Структура | Стратегии
  // @desc Одна строка описания
  // @tags ключевые слова для поиска
  //@version=6
  ```
  Перед PR прогони его через `/api/run` на нескольких символах и ТФ без ошибок.
- Проверь вручную: график, смена ТФ/символа, мульти-график, Replay, Watch, библиотека.
- Пиши в описании PR, что и как проверено. / Say in the PR what was checked and how.

## Тесты / Tests
```bash
pip install playwright numpy  # для тестов на Python; браузерным нужен установленный Google Chrome / for the Python suites; the browser ones need Google Chrome
node tests/all.mjs            # все наборы на синтетических данных, около 10 минут / every suite on synthetic data, about 10 minutes
node tests/all.mjs --only day # один раздел / one part
```
Эти же тесты GitHub запускает на каждый pull request. Если Chrome лежит в другом месте, добавь `--chrome ПУТЬ`. Что проверяет каждый набор, написано в [tests/README.md](tests/README.md).
GitHub runs the same tests on every pull request. Add `--chrome PATH` if Chrome is somewhere else. [tests/README.md](tests/README.md) says what each suite checks.

## Сообщить об ошибке / Bug reports
Открой issue: что делал, что ожидал, что получил, логи из консоли сервера и браузера, версия Node и ОС.
