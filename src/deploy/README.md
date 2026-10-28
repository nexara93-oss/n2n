# N2N Chat watchdog

The `n2n-chat.service` unit is enabled at boot and has `Restart=always`. The
watchdog is a second layer for cases where the process is still running but the
HTTP health endpoint is down, or where the service/MariaDB was stopped.

Install on the server:

```bash
sudo install -o root -g root -m 755 deploy/n2n-watchdog.sh /usr/local/sbin/n2n-watchdog.sh
sudo install -o root -g root -m 644 deploy/n2n-watchdog.service /etc/systemd/system/n2n-watchdog.service
sudo install -o root -g root -m 644 deploy/n2n-watchdog.timer /etc/systemd/system/n2n-watchdog.timer
sudo systemctl daemon-reload
sudo systemctl enable --now n2n-watchdog.timer
```

Useful commands:

```bash
systemctl list-timers n2n-watchdog.timer
sudo journalctl -u n2n-watchdog -n 50 --no-pager
sudo /usr/local/sbin/n2n-watchdog.sh
```

If you intentionally stop N2N Chat for maintenance, stop the timer too:

```bash
sudo systemctl stop n2n-watchdog.timer
sudo systemctl stop n2n-chat
# ... maintenance ...
sudo systemctl start n2n-chat
sudo systemctl start n2n-watchdog.timer
```
