#!/usr/bin/env python3
# SPDX-License-Identifier: GPL-3.0-only
# SPDX-FileCopyrightText: 2026 Qodeca sp. z o.o.
"""Press keys in the private GNOME session of gnome-session.sh, through Mutter's remote-desktop interface.

Usage: mutter-keys.py Return [Escape ...]
       mutter-keys.py --hold    keep a keyboard plugged in until stopped, as a real machine has one

It refuses to run outside that session (ERFANA_PRIVATE_GNOME=1), so a key can never land in a desktop someone uses.
"""
import os
import sys
import time

from gi.repository import Gio, GLib

KEYSYMS = {"Return": 0xFF0D, "Escape": 0xFF1B, "Tab": 0xFF09, "space": 0x20, "Shift_L": 0xFFE1}
NAME = "org.gnome.Mutter.RemoteDesktop"


def main() -> int:
    if os.environ.get("ERFANA_PRIVATE_GNOME") != "1":
        print("mutter-keys.py runs only inside gnome-session.sh", file=sys.stderr)
        return 2
    bus = Gio.bus_get_sync(Gio.BusType.SESSION)

    def call(path, interface, method, args=None):
        return bus.call_sync(NAME, path, interface, method, args, None, 0, 5000, None)

    session = call("/org/gnome/Mutter/RemoteDesktop", NAME, "CreateSession").unpack()[0]
    call(session, NAME + ".Session", "Start")
    # Windows learn of the new keyboard only now; a key sent at once reaches the shell but no window.
    time.sleep(1)
    hold = sys.argv[1:] == ["--hold"]
    # Mutter adds the keyboard with its first key.
    for key in ["Shift_L"] if hold else sys.argv[1:]:
        for down in (True, False):
            call(session, NAME + ".Session", "NotifyKeyboardKeysym", GLib.Variant("(ub)", (KEYSYMS[key], down)))
            time.sleep(0.05)
        time.sleep(0.3)
    if hold:
        GLib.MainLoop().run()
    call(session, NAME + ".Session", "Stop")
    return 0


if __name__ == "__main__":
    sys.exit(main())
