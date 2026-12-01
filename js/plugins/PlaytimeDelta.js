/*:
 * @plugindesc Delta-time-based, refresh-rate-independent playtime.
 */

(function() {
    'use strict';

    var _Game_System_initialize = Game_System.prototype.initialize;
    Game_System.prototype.initialize = function() {
        _Game_System_initialize.call(this);
        this._deltaPlaytimeSeconds = 0;
    };

    var _SceneManager_updateMain = SceneManager.updateMain;
    SceneManager.updateMain = function() {
        var previousTime = this._currentTime;
        var wasPlaying =
            this.isCurrentSceneStarted() &&
            window.$gameSystem;

        _SceneManager_updateMain.call(this);

        if (wasPlaying) {
            var delta = (this._currentTime - previousTime) / 1000;
            delta = Math.max(0, Math.min(delta, 0.25));
            $gameSystem._deltaPlaytimeSeconds += delta;
        }
    };

    Game_System.prototype.playtime = function() {
        return Math.floor(this._deltaPlaytimeSeconds);
    };
	
})();