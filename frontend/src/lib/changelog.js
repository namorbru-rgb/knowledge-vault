// Versionsverlauf: neueste Einträge zuerst.
// Die Versionsnummer (v1, v2, …) wird automatisch aus der Reihenfolge
// abgeleitet — neue Einträge einfach oben anfügen, dann zählt die App
// die Version hoch.
export const changelog = [
  {
    date: '2027-01-02',
    title: 'Fake-Check: worum es geht',
    changes: [
      'In den Details steht jetzt, dass der Inhalt geprüft wird, also ob die Aussagen stimmen, nicht ob das Video echt ist',
      'Bei Videos steht dabei, ob das Gesprochene oder nur der Begleittext geprüft wurde',
    ],
  },
  {
    date: '2026-12-29',
    title: 'Fake-Check',
    changes: [
      'Vier Balken auf der Karte zeigen, wie viel an einem Beitrag stimmt: vier heisst «stimmt», einer «falsch», graue Balken «nicht überprüfbar»',
      'In den Details stehen die geprüften Aussagen mit kurzer Begründung und Quellen',
      'Geprüft wird alles von selbst, auch Tipps, Rezepte, Anleitungen und Technik; ohne Balken bleibt nur, was keine Information enthält',
    ],
  },
  {
    date: '2026-12-29',
    title: 'Einträge verschieben',
    changes: [
      'Eigene Links und Videos lassen sich in das Wissen einer anderen Person der Familie verschieben: Karte lange drücken',
      'Bild, Text, Transkript, Notiz und Datum gehen mit; «Rückgängig» holt den Eintrag zurück',
    ],
  },
  {
    date: '2026-12-29',
    title: 'Mehr vom Titel',
    changes: [
      'Die Titel auf den Karten haben vier Zeilen und eine etwas kleinere Schrift',
      'Bei eben geteilten Links erscheint das gezeichnete Bild von selbst',
    ],
  },
  {
    date: '2026-12-29',
    title: 'Wissen auf Deutsch',
    changes: [
      'Fremdsprachige Titel und Texte erscheinen auf Deutsch, auch bei neu geteilten Links',
      'Auch das Gesprochene in Videos steht auf Deutsch da und wird über deutsche Wörter gefunden',
      'Die Suche findet Gesprochenes in Romans und Katarinas Videos, auch Wortteile',
      'Das Original steht unter «Details» und bleibt über die Suche auffindbar',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Richtige Bilder statt Symbolen',
    changes: ['Beiträge ohne eigenes Bild oder nur mit einem Logo bekommen ein gezeichnetes Bild passend zum Inhalt'],
  },
  {
    date: '2026-12-28',
    title: 'Das Neueste zuoberst',
    changes: ['Wissen ist nach dem angezeigten Datum sortiert, von neu nach alt; Einträge ohne Datum stehen am Schluss'],
  },
  {
    date: '2026-12-28',
    title: 'Bilder auf jeder Karte',
    changes: [
      'YouTube-Videos und Webseiten zeigen ihr Bild, ganz und unbeschnitten',
      'Was kein eigenes Bild hat, bekommt ein Titelbild passend zum Thema',
      'Die Liste bleibt beim Scrollen ruhig, auch wenn Bilder nachladen',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Mit einem Tippen beim Link',
    changes: [
      'Kurz auf eine Karte tippen öffnet direkt den Link',
      'Lange drücken zeigt «Details» und «Bearbeiten»',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Bild, Text und Datum auf jeder Karte',
    changes: [
      'Facebook-Beiträge zeigen Bild und Text auch dann, wenn der Link eine Anmeldung verlangt',
      'Unten links steht, wann etwas gespeichert wurde',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Teilen einfacher einrichten',
    changes: [
      'Der Kurzbefehl «Merken» entsteht jetzt aus einem Text, den du nur einsetzt',
      'Ein Bild zeigt, wie der fertige Kurzbefehl aussehen muss',
      'Was du über «Teilen» merkst, erscheint im Wissen, sobald du zum Family Hub zurückkommst',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Links direkt vom iPhone teilen',
    changes: [
      'Unter «Mehr» richtet «Direkt teilen» den Knopf «Merken» im Teilen-Menü ein',
      'Funktioniert mit Facebook, YouTube, X, Safari und anderen Apps, ohne Kopieren',
      'Jeder Link landet bei der Person, die ihn teilt',
      'Beiträge aus X zeigen Autor und Text',
    ],
  },
  {
    date: '2026-12-28',
    title: 'Dokumente mit Vorschau und mehreren Seiten',
    changes: [
      'Deine Dokumente stehen zuoberst, jedes mit Vorschaubild. Neues erfasst du mit dem Plus',
      'Ein Dokument kann mehrere Fotos oder Seiten haben, zum Beispiel Vorder- und Rückseite eines Ausweises',
      'Schon einzeln gespeicherte Seiten lassen sich zusammenfügen und wieder trennen',
      'Nur medizinische Dokumente lassen sich mit Gesundheitseinträgen verknüpfen',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Wissen nach Person',
    changes: [
      'Unter der Suche wählst du, ob du alles oder nur das Wissen einer Person siehst',
      'Die Auswahl gilt auch für die Suche',
      'Auf jeder Karte steht, von wem der Eintrag ist',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Passwörter mit 1Password',
    changes: [
      'Unter «Mehr» öffnet «Passwörter» euer 1Password, mit kurzer Anleitung zum Einrichten',
      'Bei Verträgen führt ein Knopf direkt zum passenden Login in 1Password',
      'Der Hub speichert nur den Verweis und nie ein Passwort',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Mikrofon nur noch einmal freigeben',
    changes: [
      'Nach der ersten Aufnahme fragt das iPhone nicht mehr bei jeder weiteren nach',
      'Dazwischen ist das Mikrofon stumm, nach 15 Minuten ohne Aufnahme schliesst es sich',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Mit Puk sprechen',
    changes: [
      'Roman spricht oder tippt unter «Mehr», Puk antwortet mit Text und Stimme',
      'Ein eigener Schlüssel ist dafür nicht mehr nötig',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Kalender wie auf dem iPhone',
    changes: [
      'Tag antippen und die Termine stehen direkt unter dem Monat, ohne Scrollen',
      'Farbige Striche zeigen, wer oder was an einem Tag ansteht',
      'Das Plus öffnet einen neuen Termin: sprechen, tippen oder ausfüllen, mit Ort und Ende',
      'Eigenen Termin antippen, um ihn zu ändern oder zu löschen',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Neu: Verträge & Fristen',
    changes: [
      'Versicherungen, Abos, laufende Kosten und Steuern an einem Ort, unter «Mehr»',
      'Du siehst, was alles zusammen im Jahr und im Monat kostet',
      'Fristen stehen im Kalender, die Erinnerung kommt 30, 7 und 1 Tag vorher',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Kalender: Termine sprechen und KAMA-net sehen',
    changes: [
      'Sag oder tippe «Zahnarzt am Dienstag um 14 Uhr», der Termin ist sofort eingetragen',
      'Termine lassen sich ändern, nicht nur löschen',
      'Romans Termine aus KAMA-net erscheinen im Kalender, nur zum Lesen',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Gesundheit: Berichtigen in eigenen Worten',
    changes: [
      '«Es ist links, nicht rechts» berichtigt den bestehenden Vorfall samt verbundenen Einträgen',
      'Unklares wird als Notiz gespeichert, nichts geht verloren',
      'Die App sagt, warum die KI gerade nicht antwortet und ab wann sie wieder geht',
      'Ist die Seite nicht bekannt, markiert die Körperfigur beide',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Neues Wissen: Bilder, eine Suche, ein Plus',
    changes: [
      'Die App startet direkt mit deinem Wissen als Bilderwand',
      'Eine Suche für alles, auch für Wortteile und was in deinen Videos gesagt wird',
      'Abgelaufene Vorschaubilder werden wieder geladen',
      'Links, Notizen und Fotos über ein einziges Plus merken',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Gesundheit: Atlas trägt ein, alles auf einen Blick',
    changes: [
      'Sprechen oder tippen, was los ist: Atlas macht daraus Einträge, auch mehrere auf einmal',
      'Übersicht pro Person: wie es geht, was ansteht, was wann war und wo am Körper',
      'Zusammengehöriges liegt beim selben Vorfall, mit Terminen, Fotos und Berichten',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Kalender und klare Transkript-Anzeige',
    changes: [
      'Neuer Kalender mit Terminen, Arztbesuchen und ablaufenden Dokumenten',
      'Eigene Termine lassen sich für die ganze Familie sichtbar machen',
      'Videos ohne Transkript zeigen jetzt den Grund statt «wird verarbeitet»',
    ],
  },
  {
    date: '2026-12-27',
    title: 'Anmeldung repariert',
    changes: [
      'Anmeldung funktioniert wieder mit dem aktuellen Zugangsschlüssel der App',
      'Fehlermeldung unterscheidet falsches Passwort von technischen Störungen',
    ],
  },
  {
    date: '2026-10-14',
    title: 'Family Hub: kompakte Kacheln und klare Navigation',
    changes: [
      'Vier farbige Hauptbereiche im Kachelraster, auch auf dem Handy',
      'Knowledge-Direktzugriffe für Videos, Links, Fotos und Notizen',
      'Gruppiertes Menü und feste Navigation am unteren Bildschirmrand',
      'Geplante Bereiche platzsparend aufklappbar, Versionsverlauf auf der Startseite',
    ],
  },
  {
    date: '2026-10-13',
    title: 'Family Hub: Hintergrund-Erinnerungen und persönliche Passwort-Einrichtung',
    changes: [
      'Opt-in Push-Erinnerungen mit privatem Sperrbildschirmtext',
      'Widerrufene Sitzungen verlieren sofort den Datenzugriff',
      'Persönliche Anmeldung und Bestätigungslinks direkt in der App',
      'KI-Anbieter wird vor jeder ausdrücklich bestätigten Übermittlung genannt',
    ],
  },
  {
    date: '2026-10-13',
    title: 'Family Hub: persönliche Konten, Gesundheit und privater Tresor',
    changes: [
      'Modulare Startseite mit bestehendem Knowledge-Archiv',
      'Gesundheitsverlauf, Dosierungspläne, Tageshaken und Ernährungsfavoriten',
      'Privater Dokumententresor mit einzelnen Freigaben und bestätigten KI-Vorschlägen',
      'Persönliche Anmeldung ersetzt die gemeinsame automatische Anmeldung',
    ],
  },
  {
    date: '2026-05-17',
    title: 'Suche schliesst eigene Notizen ein',
    changes: [
      'Suche findet Treffer in Notiz-Feldern von Videos und Links',
      'Vorschau im Trefferlisten-Eintrag zeigt jetzt bevorzugt die eigene Notiz',
    ],
  },
  {
    date: '2026-05-17',
    title: 'Video-Detail mit Notiz, Kategorie & Vorschau',
    changes: [
      'Detailseite zeigt grosse Vorschau (eigenes Thumbnail oder Fallback-Bild über microlink)',
      'Titel, Notiz, Kategorie und Person direkt bearbeitbar',
      'Transkriptions-Fehler wird zusammen mit dem Eintrag angezeigt',
      'Kategorie-Badge erscheint auch in der Videoliste',
    ],
  },
  {
    date: '2026-05-17',
    title: 'Personen (Familienmitglieder)',
    changes: [
      'Personen lassen sich in den Einstellungen pflegen (Emoji, Name, Farbe)',
      'Aktive Person wird oben in der Seitenleiste gewählt; neue Einträge bekommen sie automatisch',
      'Listen lassen sich per Filter-Chips nach Person eingrenzen (Alle / Person / Ohne)',
      'Jeder Eintrag zeigt einen kleinen Personen-Badge',
    ],
  },
  {
    date: '2026-05-17',
    title: 'Frisches Design & Hellmodus',
    changes: [
      'Komplett überarbeiteter Look mit Inter-Schrift, feineren Rundungen und sanften Schatten',
      'Neuer Hellmodus — Umschalter unten in der Seitenleiste (bzw. oben rechts auf dem Handy)',
      'Theme-Wahl wird gespeichert; folgt zu Beginn der System-Einstellung',
      'Status- und Akzentfarben passen sich jetzt an Hell/Dunkel an',
    ],
  },
  {
    date: '2026-05-17',
    title: 'Versionsverlauf, Mobile-Fixes & Auto-Retry',
    changes: [
      'Versionsverlauf rechts oben auf der Übersicht',
      'Video-Detailansicht bricht auf dem iPhone nicht mehr aus',
      'Fehlgeschlagene Transkriptionen werden automatisch bis zu 3× wiederholt',
      'Facebook-Share-Links (facebook.com/share/…) werden vor dem Download aufgelöst',
      'Optionaler Cookie-Support für yt-dlp (Reels & private FB-Videos)',
    ],
  },
  {
    date: '2026-05-17',
    title: 'Familien-Login',
    changes: [
      'Kein manueller Login mehr — App meldet sich automatisch mit dem Familienkonto an',
    ],
  },
  {
    date: '2026-04-21',
    title: 'Sprach-Chat mit Paperclip',
    changes: [
      'Neue Seite /voice mit Web Speech API + Claude',
      'Kontinuierliche Spracherkennung, optionales Wake-Word "Paperclip"',
      'Antworten werden laut vorgelesen',
    ],
  },
]
