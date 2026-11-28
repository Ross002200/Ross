"""notify(): bildirim yalnız Diogenes uygulamasından gider; ntfy'ye hiç istek atılmaz."""
import scan as S

_NOTIFY = S.notify  # conftest her testte notify'ı susturur; asıl işlev burada saklanır


def _yasak(*a, **k):
    raise AssertionError(f"ntfy/ağ isteği yapılmamalı: {a}")


def test_aboneli_bildirim_yalniz_uygulamaya_gider(monkeypatch):
    giden = []
    monkeypatch.delenv("DIOGENES_NO_NOTIFY", raising=False)
    monkeypatch.setenv("NTFY_TOPIC", "eski-konu")
    monkeypatch.setattr(S, "_uygulama_bildirimi", lambda *a: giden.append(a) or 1)
    monkeypatch.setattr(S.requests, "post", _yasak)
    monkeypatch.setattr(S.requests, "get", _yasak)
    _NOTIFY("Başlık", "Mesaj", ["memo"], 3)
    assert giden == [("Başlık", "Mesaj", ["memo"], 3)]


def test_abone_yoksa_ntfy_yerine_uyari(monkeypatch, capsys):
    monkeypatch.delenv("DIOGENES_NO_NOTIFY", raising=False)
    monkeypatch.setenv("NTFY_TOPIC", "eski-konu")
    for donus in (0, None):
        monkeypatch.setattr(S, "_uygulama_bildirimi", lambda *a, d=donus: d)
        monkeypatch.setattr(S.requests, "post", _yasak)
        monkeypatch.setattr(S.requests, "get", _yasak)
        _NOTIFY("Başlık", "Mesaj")
    err = capsys.readouterr().err
    assert "abone yok" in err and "gönderilemedi" in err
