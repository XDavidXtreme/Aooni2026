/*:
 * @plugindesc Loads localized text by ID with a language switch in the options menu.
 * @author Claude & XDavidXtreme
 *
 * @help
 *
 * Event text or choices can then contain:
 *   \TXT[Global.Yes]
 *
 * Script API:
 *   TextDatabase.get('Global.Yes');
 *   TextDatabase.resolve('Answer: \\TXT[Global.Yes]');
 *   TextDatabase.setLanguage(2);
 *   // 1 = English, 2 = Japanese, 3 = Korean,
 *   // 4 = Simplified Chinese, 5 = Traditional Chinese
 *
 */

(function() {
  'use strict';

  var LANGUAGE_VARIABLE_ID = 109;
  var DEFAULT_LANGUAGE = 1;
  var LANGUAGES = {
    1: { db: '$dataTextEnglish', src: 'Text.json', label: 'Menu.Options.LanguageEnglish' },
    2: { db: '$dataTextJapanese', src: 'Text-JP.json', label: 'Menu.Options.LanguageJapanese' },
    3: { db: '$dataTextKorean', src: 'Text-KR.json', label: 'Menu.Options.LanguageKorean' },
    4: { db: '$dataTextChineseSimplified', src: 'Text-CN.json', label: 'Menu.Options.LanguageChineseSimplified',
         font: 'Microsoft YaHei, PingFang SC, Noto Sans CJK SC, SimHei, sans-serif' },
    5: { db: '$dataTextChineseTraditional', src: 'Text-TW.json', label: 'Menu.Options.LanguageChineseTraditional',
         font: 'Microsoft JhengHei, PingFang TC, Noto Sans CJK TC, PMingLiU, sans-serif' }
  };
  var IDS = Object.keys(LANGUAGES).map(Number);
  var REF = /\\TXT\[([A-Za-z0-9_.-]+(?:\[\d+\][A-Za-z0-9_.-]*)*)\]/gi;
  var HAS_REF = /\\TXT\[[A-Za-z0-9_.-]+(?:\[\d+\][A-Za-z0-9_.-]*)*\]/i;
  // Database fields copied from Text*.json by ID: [global, namespace, {field: textKey}]
  var ID_DATABASES = [
    ['$dataItems', 'Items', { name: 'Name', description: 'Description' }],
    ['$dataActors', 'Actors', { name: 'Name', nickname: 'Nickname', profile: 'Profile' }],
    ['$dataClasses', 'Classes', { name: 'Name' }]
  ];
  var TERMS = [['basic', 'Basic'], ['commands', 'Commands'], ['params', 'Params'], ['messages', 'Messages']];
  var ACTOR_FIELDS = ['name', 'nickname', 'profile'];

  var bindings = {}; // group key -> { root, list: [[container, key, source text]] }
  var warned = {};
  var localized = false;

  function hasOwn(object, key) {
    return Object.prototype.hasOwnProperty.call(object, key);
  }

  function isObject(value) {
    return !!value && typeof value === 'object';
  }

  IDS.forEach(function(id) {
    var lang = LANGUAGES[id];
    var registered = DataManager._databaseFiles.some(function(file) {
      return file.name === lang.db;
    });
    if (!registered) DataManager._databaseFiles.push({ name: lang.db, src: lang.src });
  });

  function isLanguageDatabase(object) {
    return IDS.some(function(id) { return window[LANGUAGES[id].db] === object; });
  }

  function lookup(id) {
    var value = window.$dataText;
    if (!isObject(value)) return undefined;
    if (hasOwn(value, id)) return value[id];
    var parts = String(id).replace(/\[(\d+)\]/g, '.$1').split('.');
    for (var i = 0; i < parts.length; i++) {
      if (!isObject(value) || !hasOwn(value, parts[i])) return undefined;
      value = value[parts[i]];
    }
    return value;
  }

  function updateLanguageVariable() {
    if (window.$gameVariables && $gameVariables.value(LANGUAGE_VARIABLE_ID) !== TextDatabase.languageId) {
      $gameVariables.setValue(LANGUAGE_VARIABLE_ID, TextDatabase.languageId);
    }
  }

  // Resolves every \TXT[...] string under root and remembers where it was, so a
  // language switch can re-resolve it from the original source text.
  function localizeObject(root, groupKey) {
    if (!isObject(root)) return;
    var group = groupKey && bindings[groupKey];
    if (group && group.root === root) return applyBindings(group);
    var list = [];
    (function visit(container) {
      Object.keys(container).forEach(function(key) {
        var value = container[key];
        if (typeof value === 'string') {
          if (!HAS_REF.test(value)) return;
          list.push([container, key, value]);
          container[key] = TextDatabase.resolve(value);
        } else if (isObject(value)) {
          visit(value);
        }
      });
    })(root);
    if (groupKey) bindings[groupKey] = { root: root, list: list };
  }

  function applyBindings(group) {
    group.list.forEach(function(binding) {
      binding[0][binding[1]] = TextDatabase.resolve(binding[2]);
    });
  }

  function localizeIdDatabases() {
    ID_DATABASES.forEach(function(entry) {
      var database = window[entry[0]];
      var fields = entry[2];
      if (!Array.isArray(database)) return;
      database.forEach(function(item, index) {
        if (index === 0 || !isObject(item)) return;
        var text = lookup(entry[1] + '[' + item.id + ']');
        if (!isObject(text)) return;
        Object.keys(fields).forEach(function(field) {
          if (typeof text[fields[field]] === 'string') item[field] = TextDatabase.resolve(text[fields[field]]);
        });
      });
    });
  }

  function localizeSystemTerms() {
    var system = window.$dataSystem;
    if (!system || !isObject(system.terms)) return;
    TERMS.forEach(function(pair) {
      var target = system.terms[pair[0]];
      var source = lookup('Terms.' + pair[1]);
      var isArray = Array.isArray(target);
      if (isArray ? !Array.isArray(source) : !isObject(target) || !isObject(source)) return;
      Object.keys(source).forEach(function(key) {
        if (typeof source[key] === 'string' && (isArray || hasOwn(target, key))) {
          target[key] = TextDatabase.resolve(source[key]);
        }
      });
    });
    var unit = lookup('Terms.CurrencyUnit');
    if (typeof unit === 'string') system.currencyUnit = TextDatabase.resolve(unit);
  }

  // Actor names the player has not changed follow the language; renamed ones stay.
  function actorDefaults() {
    return (window.$dataActors || []).map(function(actor) {
      return actor && ACTOR_FIELDS.map(function(field) { return actor[field]; });
    });
  }

  function refreshGameActors(previous) {
    if (!window.$gameActors || !Array.isArray($gameActors._data)) return;
    $gameActors._data.forEach(function(actor, index) {
      var current = window.$dataActors && $dataActors[index];
      if (!actor || !previous[index] || !current) return;
      ACTOR_FIELDS.forEach(function(field, i) {
        if (actor['_' + field] === previous[index][i]) actor['_' + field] = current[field];
      });
    });
  }

  function groupKeyFor(object) {
    if (object === window.$dataMap) return '$dataMap';
    if (object === window.$testEvent) return '$testEvent';
    var file = DataManager._databaseFiles.filter(function(f) { return window[f.name] === object; })[0];
    return file ? file.name : null;
  }

  function localizeDatabases() {
    DataManager._databaseFiles.forEach(function(file) {
      if (!isLanguageDatabase(window[file.name])) localizeObject(window[file.name], file.name);
    });
    if (window.$testEvent) localizeObject(window.$testEvent, '$testEvent');
    localizeIdDatabases();
    localizeSystemTerms();
    localized = true;
  }

  var TextDatabase = window.TextDatabase = {
    languageIds: IDS,
    languageId: DEFAULT_LANGUAGE,
    value: lookup,

    has: function(id) {
      return lookup(id) !== undefined;
    },

    get: function(id) {
      id = String(id || '').trim();
      var value = lookup(id);
      if (typeof value === 'string') return value;
      if (!warned[id]) {
        warned[id] = true;
        if (window.console) console.warn('Missing text ID: ' + id);
      }
      return '[Missing text: ' + id + ']';
    },

    resolve: function(text) {
      if (typeof text !== 'string') return text;
      for (var pass = 0; pass < 10 && HAS_REF.test(text); pass++) {
        text = text.replace(REF, function(match, id) { return TextDatabase.get(id); });
      }
      return text;
    },

    setLanguage: function(id) {
      var lang = LANGUAGES[id];
      var database = lang && window[lang.db];
      if (!database) return false;
      if (TextDatabase.languageId !== id || window.$dataText !== database) {
        var previousActors = actorDefaults();
        window.$dataText = database;
        TextDatabase.languageId = id;
        warned = {};
        if (localized) {
          Object.keys(bindings).forEach(function(key) { applyBindings(bindings[key]); });
          localizeIdDatabases();
          localizeSystemTerms();
          refreshGameActors(previousActors);
        }
      }
      ConfigManager.languageId = id;
      updateLanguageVariable();
      return true;
    }
  };

  ConfigManager.languageId = DEFAULT_LANGUAGE;

  var _ConfigManager_makeData = ConfigManager.makeData;
  ConfigManager.makeData = function() {
    var config = _ConfigManager_makeData.call(this);
    config.languageId = this.languageId;
    return config;
  };

  var _ConfigManager_applyData = ConfigManager.applyData;
  ConfigManager.applyData = function(config) {
    _ConfigManager_applyData.call(this, config);
    this.languageId = LANGUAGES[config.languageId] ? config.languageId : DEFAULT_LANGUAGE;
  };

  var _DataManager_createGameObjects = DataManager.createGameObjects;
  DataManager.createGameObjects = function() {
    _DataManager_createGameObjects.call(this);
    updateLanguageVariable();
  };

  var _DataManager_extractSaveContents = DataManager.extractSaveContents;
  DataManager.extractSaveContents = function(contents) {
    _DataManager_extractSaveContents.call(this, contents);
    updateLanguageVariable();
  };

  var _DataManager_onLoad = DataManager.onLoad;
  DataManager.onLoad = function(object) {
    _DataManager_onLoad.call(this, object);
    if (window.$dataText && !isLanguageDatabase(object)) localizeObject(object, groupKeyFor(object));
  };

  var _DataManager_isDatabaseLoaded = DataManager.isDatabaseLoaded;
  DataManager.isDatabaseLoaded = function() {
    if (!_DataManager_isDatabaseLoaded.call(this)) return false;
    if (!TextDatabase.setLanguage(ConfigManager.languageId)) return false;
    if (!localized) localizeDatabases();
    return true;
  };

  // Use the active language's font, if it has one, for menus and messages.
  function languageFont() {
    return LANGUAGES[TextDatabase.languageId].font;
  }

  var _Window_Base_standardFontFace = Window_Base.prototype.standardFontFace;
  Window_Base.prototype.standardFontFace = function() {
    return languageFont() || _Window_Base_standardFontFace.call(this);
  };

  var _Game_System_getMessageFontName = Game_System.prototype.getMessageFontName;
  if (_Game_System_getMessageFontName) {
    Game_System.prototype.getMessageFontName = function() {
      return languageFont() || _Game_System_getMessageFontName.call(this);
    };
  }

  var _Window_Base_convertEscapeCharacters = Window_Base.prototype.convertEscapeCharacters;
  Window_Base.prototype.convertEscapeCharacters = function(text) {
    return _Window_Base_convertEscapeCharacters.call(this, TextDatabase.resolve(text));
  };

  // Name input pages by language; any other language gets one page of English letters.
  // Index 88 is the page button and 89 confirms, as in the built-in tables.
  function latinPage(pageLabel, okLabel) {
    return Window_NameInput.LATIN1.slice(0, 88).concat([pageLabel, okLabel]);
  }
  var HANGUL_PAGE = [
    'ㄱ','ㄴ','ㄷ','ㄹ','ㅁ',  'ㅏ','ㅑ','ㅓ','ㅕ','ㅗ',
    'ㅂ','ㅅ','ㅇ','ㅈ','ㅊ',  'ㅛ','ㅜ','ㅠ','ㅡ','ㅣ',
    'ㅋ','ㅌ','ㅍ','ㅎ','',    'ㅐ','ㅒ','ㅔ','ㅖ','',
    'ㄲ','ㄸ','ㅃ','ㅆ','ㅉ',  'ㅘ','ㅙ','ㅚ','ㅝ','ㅞ',
    '','','','','',            'ㅟ','ㅢ','','','',
    '','','','','',            '','','','','',
    '0','1','2','3','4',       '5','6','7','8','9',
    '!','?','.',',','-',       '~','(',')','&','',
    '','','','','',            '','',' ','영문','확인'
  ];
  var NAME_TABLES = {
    2: [Window_NameInput.JAPAN1, Window_NameInput.JAPAN2, Window_NameInput.JAPAN3],
    3: [HANGUL_PAGE, latinPage('한글', '확인')]
  };
  var LATIN_TABLE = [latinPage('', 'OK')];
  Window_NameInput.prototype.table = function() {
    return NAME_TABLES[TextDatabase.languageId] || LATIN_TABLE;
  };

  // Hangul typing, like a Korean keyboard: jamo join the syllable being typed
  // (ㄷ ㅏ ㄹ ㄱ → 닭, then ㅏ → 달가), and back removes one jamo of it at a time.
  var INITIALS = 'ㄱㄲㄴㄷㄸㄹㅁㅂㅃㅅㅆㅇㅈㅉㅊㅋㅌㅍㅎ';
  var VOWELS = 'ㅏㅐㅑㅒㅓㅔㅕㅖㅗㅘㅙㅚㅛㅜㅝㅞㅟㅠㅡㅢㅣ';
  var FINALS = '_ㄱㄲㄳㄴㄵㄶㄷㄹㄺㄻㄼㄽㄾㄿㅀㅁㅂㅄㅅㅆㅇㅈㅊㅋㅌㅍㅎ'; // index 0: no final
  var PAIRS = {
    'ㅗㅏ': 'ㅘ', 'ㅗㅐ': 'ㅙ', 'ㅗㅣ': 'ㅚ', 'ㅜㅓ': 'ㅝ', 'ㅜㅔ': 'ㅞ', 'ㅜㅣ': 'ㅟ', 'ㅡㅣ': 'ㅢ',
    'ㄱㅅ': 'ㄳ', 'ㄴㅈ': 'ㄵ', 'ㄴㅎ': 'ㄶ', 'ㄹㄱ': 'ㄺ', 'ㄹㅁ': 'ㄻ', 'ㄹㅂ': 'ㄼ', 'ㄹㅅ': 'ㄽ',
    'ㄹㅌ': 'ㄾ', 'ㄹㅍ': 'ㄿ', 'ㄹㅎ': 'ㅀ', 'ㅂㅅ': 'ㅄ'
  };
  var SPLITS = {};
  Object.keys(PAIRS).forEach(function(pair) { SPLITS[PAIRS[pair]] = pair; });
  var JAMO = /^[ㄱ-ㅣ]$/;

  function syllable(initial, vowel, final) {
    return String.fromCharCode(0xAC00 + (initial * 21 + vowel) * 28 + (final || 0));
  }

  function jamoOf(ch) { // [initial, vowel, final] indexes of a Hangul syllable, or null
    var code = ch.charCodeAt(0) - 0xAC00;
    return code >= 0 && code < 11172 ? [Math.floor(code / 588), Math.floor(code % 588 / 28), code % 28] : null;
  }

  // What the last character turns into when ch is typed after it, or null.
  function joinJamo(last, ch) {
    var parts = jamoOf(last);
    var vowel = VOWELS.indexOf(ch);
    if (!parts) {
      if (vowel >= 0 && INITIALS.indexOf(last) >= 0) return syllable(INITIALS.indexOf(last), vowel);
      return VOWELS.indexOf(last) >= 0 && PAIRS[last + ch] || null;
    }
    var initial = parts[0], v = parts[1], final = FINALS[parts[2]];
    if (parts[2] === 0) {
      if (vowel >= 0) return PAIRS[VOWELS[v] + ch] ? syllable(initial, VOWELS.indexOf(PAIRS[VOWELS[v] + ch])) : null;
      return FINALS.indexOf(ch) > 0 ? syllable(initial, v, FINALS.indexOf(ch)) : null;
    }
    if (vowel < 0) return PAIRS[final + ch] ? syllable(initial, v, FINALS.indexOf(PAIRS[final + ch])) : null;
    // A vowel after a final consonant takes that consonant as its initial: 한 + ㅏ → 하나
    var split = SPLITS[final] || '_' + final;
    return syllable(initial, v, FINALS.indexOf(split[0])) + syllable(INITIALS.indexOf(split[1]), vowel);
  }

  // The last character with its last jamo removed ('' when nothing is left).
  function dropJamo(last) {
    var parts = jamoOf(last);
    if (!parts) return SPLITS[last] ? SPLITS[last][0] : '';
    var initial = parts[0], v = parts[1], final = FINALS[parts[2]];
    if (parts[2]) return syllable(initial, v, SPLITS[final] ? FINALS.indexOf(SPLITS[final][0]) : 0);
    return SPLITS[VOWELS[v]] ? syllable(initial, VOWELS.indexOf(SPLITS[VOWELS[v]][0])) : INITIALS[initial];
  }

  var _Window_NameEdit_add = Window_NameEdit.prototype.add;
  Window_NameEdit.prototype.add = function(ch) {
    var joined = this._composing && this._index > 0 && joinJamo(this._name.slice(-1), ch);
    if (joined && this._name.length - 1 + joined.length <= this._maxLength) {
      this._name = this._name.slice(0, -1) + joined;
      this._index = this._name.length;
      this.refresh();
      return true;
    }
    if (!_Window_NameEdit_add.call(this, ch)) return false;
    this._composing = JAMO.test(ch);
    return true;
  };

  var _Window_NameEdit_back = Window_NameEdit.prototype.back;
  Window_NameEdit.prototype.back = function() {
    var rest = this._composing && this._index > 0 ? dropJamo(this._name.slice(-1)) : '';
    if (!rest) {
      this._composing = false;
      return _Window_NameEdit_back.call(this);
    }
    this._name = this._name.slice(0, -1) + rest;
    this.refresh();
    return true;
  };

  var _Window_NameEdit_restoreDefault = Window_NameEdit.prototype.restoreDefault;
  Window_NameEdit.prototype.restoreDefault = function() {
    this._composing = false;
    return _Window_NameEdit_restoreDefault.call(this);
  };

  var _Game_Interpreter_command111 = Game_Interpreter.prototype.command111;
  Game_Interpreter.prototype.command111 = function() {
    var params = this._params;
    var actor = params[0] === 4 && params[2] === 1 && $gameActors.actor(params[1]);
    if (!actor) return _Game_Interpreter_command111.call(this);
    this._branch[this._indent] = actor.name().normalize('NFKC') === String(params[3]).normalize('NFKC');
    if (!this._branch[this._indent]) this.skipBranch();
    return true;
  };

  if (typeof Window_Options === 'undefined') return;

  Window_Options.prototype.booleanStatusText = function(value) {
    return TextDatabase.get(value ? 'Global.On' : 'Global.Off');
  };

  var _Window_Options_addGeneralOptions = Window_Options.prototype.addGeneralOptions;
  Window_Options.prototype.addGeneralOptions = function() {
    this.addCommand(TextDatabase.get('Menu.Options.Language'), 'language');
    _Window_Options_addGeneralOptions.call(this);
  };

  var _Window_Options_statusText = Window_Options.prototype.statusText;
  Window_Options.prototype.statusText = function(index) {
    if (this.commandSymbol(index) !== 'language') return _Window_Options_statusText.call(this, index);
    return TextDatabase.get(LANGUAGES[ConfigManager.languageId].label);
  };

  Window_Options.prototype.changeLanguage = function(offset) {
    var next = IDS[(IDS.indexOf(ConfigManager.languageId) + offset + IDS.length) % IDS.length];
    var index = this.index();
    if (next !== ConfigManager.languageId && TextDatabase.setLanguage(next)) {
      this.refresh();
      this.select(Math.min(index, this.maxItems() - 1));
      SoundManager.playCursor();
    }
  };

  // OK and right step forward through the languages, left steps back.
  [['processOk', 1], ['cursorRight', 1], ['cursorLeft', -1]].forEach(function(pair) {
    var original = Window_Options.prototype[pair[0]];
    Window_Options.prototype[pair[0]] = function(wrap) {
      if (this.commandSymbol(this.index()) === 'language') this.changeLanguage(pair[1]);
      else original.call(this, wrap);
    };
  });
})();
