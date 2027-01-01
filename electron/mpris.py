"""MPRIS bridge. The app owns playback, this process only forwards controls."""
import sys
import json
import time
import dbus
import dbus.service
from dbus.mainloop.glib import DBusGMainLoop
from gi.repository import GLib

ROOT = 'org.mpris.MediaPlayer2'
PLAYER = ROOT + '.Player'
PROPS = 'org.freedesktop.DBus.Properties'
PATH = '/org/mpris/MediaPlayer2'
DBusGMainLoop(set_as_default=True)
loop = GLib.MainLoop()

def command(action, value=None):
    print(json.dumps([action, value]), flush=True)

class Resonance(dbus.service.Object):
    def __init__(self):
        name = dbus.service.BusName(ROOT + '.Resonance', bus=dbus.SessionBus(), do_not_queue=True)
        super().__init__(name, PATH)
        self.status = 'Paused'
        self.pos = 0
        self.started = time.monotonic()
        self.volume = 1.
        self.meta = dbus.Dictionary({}, signature='sv')
        self.duration = 0

    def position(self):
        delta = (time.monotonic()-self.started) if self.status == 'Playing' else 0
        return dbus.Int64(min(self.duration, int(self.pos + delta*1e6)))

    def update(self, s):
        old = self.GetAll(PLAYER)
        oldpos = self.position()
        self.status = 'Playing' if s['playing'] else 'Paused'
        self.volume = float(s['volume'])
        self.pos = int(s['time']*1e6)
        self.duration = int(s['duration']*1e6)
        self.started = time.monotonic()
        self.meta = dbus.Dictionary({
            'mpris:trackid':dbus.ObjectPath(PATH+'/Track/t'+str(s['key'])),
            'mpris:length':dbus.Int64(self.duration),
            'xesam:title':s['title'], 'xesam:artist':dbus.Array([s['artist']],signature='s')
        },signature='sv')
        if isinstance(s['cover'],str) and s['cover'].startswith('https://'):
            self.meta['mpris:artUrl'] = s['cover']
        diff = {k:v for k,v in self.GetAll(PLAYER).items() if k!='Position' and old.get(k)!=v}
        if diff:
            self.PropertiesChanged(PLAYER,diff,[])
        if abs(oldpos-self.pos)>1500000:
            self.Seeked(self.pos)

    @dbus.service.method(PROPS,in_signature='s',out_signature='a{sv}')
    def GetAll(self,interface):
        if interface==ROOT:
            return dict(Identity='共鸣',DesktopEntry='resonance-music',CanQuit=True,CanRaise=True,
                        HasTrackList=False,SupportedUriSchemes=dbus.Array([],signature='s'),
                        SupportedMimeTypes=dbus.Array([],signature='s'))
        return dict(PlaybackStatus=self.status,Metadata=self.meta,Volume=self.volume,
                    Rate=1.,MinimumRate=1.,MaximumRate=1.,Position=self.position(),
                    CanGoNext=True,CanGoPrevious=True,CanPlay=True,CanPause=True,CanSeek=True,CanControl=True)

    @dbus.service.method(PROPS,in_signature='ss',out_signature='v')
    def Get(self,interface,key):
        return self.GetAll(interface)[key]

    @dbus.service.method(PROPS,in_signature='ssv',out_signature='')
    def Set(self,interface,key,value):
        if interface==PLAYER and key=='Volume':
            command('volume',max(0.,min(float(value),1.)))

    @dbus.service.signal(PROPS,signature='sa{sv}as')
    def PropertiesChanged(self,interface,changes,invalid): pass

    @dbus.service.signal(PLAYER,signature='x')
    def Seeked(self,position): pass

    @dbus.service.method(ROOT)
    def Raise(self): command('raise')
    @dbus.service.method(ROOT)
    def Quit(self): command('quit')
    @dbus.service.method(PLAYER)
    def Next(self): command('next')
    @dbus.service.method(PLAYER)
    def Previous(self): command('previous')
    @dbus.service.method(PLAYER)
    def PlayPause(self): command('toggle')
    @dbus.service.method(PLAYER)
    def Play(self): command('play')
    @dbus.service.method(PLAYER)
    def Pause(self): command('pause')
    @dbus.service.method(PLAYER)
    def Stop(self): command('stop')
    @dbus.service.method(PLAYER,in_signature='x')
    def Seek(self,offset): command('seek',(self.position()+offset)/1e6)
    @dbus.service.method(PLAYER,in_signature='ox')
    def SetPosition(self,track,position):
        if track==self.meta.get('mpris:trackid'):
            command('seek',position/1e6)

service=Resonance()
def receive(source,condition):
    line=sys.stdin.readline()
    if not line:
        loop.quit()
        return False
    service.update(json.loads(line))
    return True

GLib.io_add_watch(sys.stdin,GLib.IO_IN|GLib.IO_HUP,receive)
command('ready')
loop.run()
