"""Which macOS permissions does the process responsible for this one have?

Read-only and silent: only preflight calls (never the request variants), so no prompt appears and
nothing is written. Run it with the system's python3 or any other:

    python3 kb/plans/2026-12-17-onboarding/research/permission-preflight.py

In a session started by Vibench it reports Vibench's permissions, in a terminal the terminal's.
TCCAccessPreflight and responsibility_get_pid_responsible_for_pid are private API: fine for a survey,
the product uses public calls wherever there is one (see ../permissions.md).
"""

import ctypes
import os

TCC = ctypes.CDLL('/System/Library/PrivateFrameworks/TCC.framework/TCC')
CF = ctypes.CDLL('/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation')
AE = ctypes.CDLL('/System/Library/Frameworks/CoreServices.framework/CoreServices')
SYSTEM = ctypes.CDLL('/usr/lib/libSystem.B.dylib')

UTF8 = 0x08000100
WILDCARD = int.from_bytes(b'****', 'big')
TCC_STATES = {0: 'granted', 1: 'denied', 2: 'not determined'}
AE_STATES = {0: 'granted', -1743: 'denied', -1744: 'not determined', -600: 'target not running'}

SERVICES = (
    'Accessibility ScreenCapture ListenEvent PostEvent SystemPolicyAllFiles '
    'SystemPolicyDesktopFolder SystemPolicyDocumentsFolder SystemPolicyDownloadsFolder '
    'SystemPolicyRemovableVolumes SystemPolicyNetworkVolumes SystemPolicyAppData '
    'SystemPolicyAppBundles SystemPolicySysAdminFiles DeveloperTool AudioCapture Microphone Camera '
    'AddressBook Calendar Reminders Photos SpeechRecognition BluetoothAlways MediaLibrary'
).split()
TARGETS = (
    'com.apple.systemevents com.apple.finder com.apple.systempreferences com.apple.Terminal '
    'com.googlecode.iterm2 com.google.Chrome com.apple.Safari'
).split()


class AEDesc(ctypes.Structure):
    _pack_ = 2
    _fields_ = [('descriptorType', ctypes.c_uint32), ('dataHandle', ctypes.c_void_p)]


TCC.TCCAccessPreflight.argtypes = [ctypes.c_void_p, ctypes.c_void_p]
TCC.TCCAccessPreflight.restype = ctypes.c_int
CF.CFStringCreateWithCString.argtypes = [ctypes.c_void_p, ctypes.c_char_p, ctypes.c_uint32]
CF.CFStringCreateWithCString.restype = ctypes.c_void_p
AE.AECreateDesc.argtypes = [ctypes.c_uint32, ctypes.c_char_p, ctypes.c_long, ctypes.POINTER(AEDesc)]
AE.AEDeterminePermissionToAutomateTarget.argtypes = [
    ctypes.POINTER(AEDesc),
    ctypes.c_uint32,
    ctypes.c_uint32,
    ctypes.c_ubyte,
]
AE.AEDeterminePermissionToAutomateTarget.restype = ctypes.c_int32


def responsible_path() -> str:
    pid = SYSTEM.responsibility_get_pid_responsible_for_pid(os.getpid())
    buffer = ctypes.create_string_buffer(4096)
    SYSTEM.proc_pidpath(pid, buffer, len(buffer))
    return f'{buffer.value.decode()} (pid {pid})'


def tcc_state(service: str) -> str:
    name = CF.CFStringCreateWithCString(None, f'kTCCService{service}'.encode(), UTF8)
    value = TCC.TCCAccessPreflight(name, None)
    return TCC_STATES.get(value, str(value))


def automation_state(bundle: str) -> str:
    target = AEDesc()
    raw = bundle.encode()
    AE.AECreateDesc(int.from_bytes(b'bund', 'big'), raw, len(raw), ctypes.byref(target))
    # The last argument is askUserIfNeeded: 0 never prompts.
    status = AE.AEDeterminePermissionToAutomateTarget(ctypes.byref(target), WILDCARD, WILDCARD, 0)
    return AE_STATES.get(status, str(status))


print('responsible:', responsible_path())
for service in SERVICES:
    print(f'{service:30} {tcc_state(service)}')
print('-- automation')
for bundle in TARGETS:
    print(f'{bundle:30} {automation_state(bundle)}')
