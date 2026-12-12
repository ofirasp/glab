"""Regression test for power commands left behind across desktop restarts."""
import importlib.util
from pathlib import Path
import tempfile
import time
from unittest.mock import Mock, patch

script = Path(__file__).resolve().parents[1] / 'src/GuitarPracticeLab.Web/Desktop/desktop-session.py'
spec = importlib.util.spec_from_file_location('desktop_session', script)
module = importlib.util.module_from_spec(spec)
spec.loader.exec_module(module)

with tempfile.TemporaryDirectory() as directory:
    root = Path(directory)
    first = module.DesktopSession(root)
    restarted = module.DesktopSession(root)
    request = {
        'id': 'shutdown-test',
        'action': 'poweroff',
        'created': time.time(),
        'desktopSessionId': first.desktop_session_id,
    }
    with patch.object(module.subprocess, 'run', return_value=Mock(returncode=0)) as run:
        first.handle(request)
        first.handle(request)
        restarted.handle(request)
        restarted.handle({key: value for key, value in request.items() if key != 'desktopSessionId'})
        run.assert_called_once()
        restarted.handle({
            **request,
            'id': 'new-shutdown-test',
            'desktopSessionId': restarted.desktop_session_id,
        })
        assert run.call_count == 2

print('PASS shutdown runs once in its original desktop session and cannot replay after restart')

with tempfile.TemporaryDirectory() as directory:
    agent = module.DesktopSession(Path(directory))
    lesson = Mock(poll=Mock(return_value=None))
    agent.process = lesson
    command = {'id':'exit-test', 'action':'exit-desktop', 'created':time.time(),
               'desktopSessionId':agent.desktop_session_id}
    with patch.object(module.subprocess, 'run', return_value=Mock(returncode=0)) as run:
        agent.handle(command)
        agent.handle(command)
        run.assert_called_once()
        assert run.call_args.args[0][:3] == ['pkill','-TERM','-f']
        pattern = run.call_args.args[0][3]
        assert module.re.escape(str(Path.home()/'.config/guitar-lab-browser')) in pattern
        assert module.re.escape(str(Path.home()/'.config/guitar-lab-lessons')) not in pattern
        assert agent.desktop_result == {'id':'exit-test','error':''}
        lesson.terminate.assert_not_called()
        agent.handle({**command,'id':'wrong-session','desktopSessionId':'old-desktop'})
        agent.handle({**command,'id':'old-exit','created':time.time()-60})
        run.assert_called_once()
        run.return_value=Mock(returncode=1)
        agent.handle({**command,'id':'already-closed'})
        assert agent.desktop_result['error']==''
        run.return_value=Mock(returncode=2,stderr='Permission denied')
        agent.handle({**command,'id':'failed-exit'})
        assert agent.desktop_result=={'id':'failed-exit','error':'Permission denied'}
print('PASS desktop exit targets only the kiosk, preserves lesson windows, rejects stale/session-mismatched requests, and reports failures without real browser termination')

with tempfile.TemporaryDirectory() as directory:
    agent = module.DesktopSession(Path(directory))
    with patch.dict(module.os.environ, {'WAYLAND_DISPLAY': 'test-wayland'}):
        with patch.object(module.subprocess, 'Popen', return_value=Mock(poll=Mock(return_value=None))) as launch:
            agent.check_auto_idle()
            assert launch.call_args.args[0][:4] == ['swayidle', '-w', 'timeout', '600']

    (agent.root / 'screen-settings.json').write_text('{"style":"clock","idleMinutes":5}')
    agent.next_settings_check = 0
    with patch.dict(module.os.environ, {'WAYLAND_DISPLAY': 'test-wayland'}):
        with patch.object(module.subprocess, 'Popen', return_value=Mock(poll=Mock(return_value=None))) as launch:
            agent.check_auto_idle()
            assert launch.call_args.args[0][:4] == ['swayidle', '-w', 'timeout', '300']
            assert agent.saver_style == 'clock'

    with patch.object(module.subprocess, 'run') as run:
        agent.check_auto_idle()
        run.assert_not_called()
        agent.idle_marker.touch()
        run.return_value = Mock(returncode=0, stdout='Paused\nPlaying\n', stderr='')
        agent.check_auto_idle()
        run.assert_called_once()
        assert not agent.auto_screen_sleep

        agent.next_idle_check = 0
        run.return_value = Mock(returncode=0, stdout='Paused\n', stderr='')
        agent.status()
        assert '"screenShield": true' in (agent.root / 'status.json').read_text()
        assert run.call_args.args[0] == ['playerctl', '--all-players', 'status']

        def send(action):
            agent.handle({'action': action, 'id': action, 'created': time.time(),
                          'desktopSessionId': agent.desktop_session_id})

        send('screen-wake')
        agent.status()
        assert '"screenShield": false' in (agent.root / 'status.json').read_text()
        assert agent.suppress_idle_until_activity
        agent.idle_marker.unlink()
        agent.check_auto_idle()
        assert not agent.suppress_idle_until_activity

        send('screen-sleep')
        agent.status()
        assert '"screenShield": true' in (agent.root / 'status.json').read_text()
        send('screen-wake')
        agent.status()
        assert '"screenShield": false' in (agent.root / 'status.json').read_text()
        assert run.call_count == 2

print('PASS idle and manual saver state, playback suppression, and wake without display power commands')

with tempfile.TemporaryDirectory() as directory:
    moment = [0.0]
    with patch.object(module.time, 'monotonic', side_effect=lambda: moment[0]):
        agent = module.DesktopSession(Path(directory))
        (agent.root / 'power-settings.json').write_text('{"idleShutdownEnabled":true}')
        process = Mock(poll=Mock(return_value=None))
        paused = Mock(returncode=0, stdout='Paused\n', stderr='')
        with patch.dict(module.os.environ, {'WAYLAND_DISPLAY':'test-wayland'}), \
             patch.object(module.subprocess,'Popen',return_value=process) as launch, \
             patch.object(module.subprocess,'run',return_value=paused) as player:
            agent.check_power_idle()
            assert launch.call_args.args[0][:4] == ['swayidle','-w','timeout','1']
            assert agent.power_idle_known and agent.power_idle_seconds == 0
            agent.power_idle_marker.touch();moment[0]=181;agent.check_power_idle()
            assert agent.power_idle_seconds == 181
            player.return_value=Mock(returncode=0,stdout='Paused\nPlaying\n',stderr='')
            moment[0]=182;agent.check_power_idle();assert agent.power_idle_seconds == 0
            player.return_value=paused;moment[0]=183;agent.check_power_idle();assert agent.power_idle_seconds == 1
            agent.power_idle_marker.unlink();moment[0]=184;agent.check_power_idle();assert agent.power_idle_seconds == 0
            player.return_value=Mock(returncode=1,stdout='',stderr='Playback service failed')
            moment[0]=185;agent.check_power_idle();assert not agent.power_idle_known
            (agent.root/'power-settings.json').write_text('{"idleShutdownEnabled":false}')
            moment[0]=186;agent.check_power_idle();process.terminate.assert_called_once()
            assert not agent.power_idle_known and agent.power_idle_process is None
            assert all(call.args[0][0]=='playerctl' for call in player.call_args_list),'Idle detection never shuts down directly'
print('PASS independent input idle watcher, all-player playback reset, pause timing, unknown playback suppression and disabled watcher cleanup; no shutdown commands executed')
