# Kontrak usulan integrasi booking FIMO dan ERP

Untuk tim IT vendor ERP dan pengelola FIMO Trans Jogja. Branch ini menyediakan panel **Sync ERP** dalam kondisi **ERP belum terhubung**. URL, struktur data, dan aturan konfirmasi di bawah merupakan usulan kontrak v1 untuk sandbox. Kedua adaptor API dan proses penerapan masih perlu diimplementasikan setelah pemetaan dengan vendor.

## Dua akses baca yang independen

| Pemanggil | Layanan yang dibaca | Hak dan batas data |
|---|---|---|
| ERP | API booking FIMO | GET untuk booking branding Trans Jogja dalam lingkup organisasi yang disetujui, rincian media, nilai efektif dan jadwal termin |
| FIMO | API keuangan ERP | GET untuk invoice, kuitansi, alokasi pembayaran dan koreksi terkait booking FIMO dalam lingkup yang sama |

Pengelola masing-masing layanan menerbitkan kredensial server-to-server terpisah untuk sandbox dan operasional. Gunakan HTTPS, scope baca terbatas, rotasi kredensial, dan simpan rahasia di sisi server. Vendor mengakses antarmuka integrasi, tanpa kredensial staf atau koneksi database. ERP menentukan sendiri cara menampilkan atau menyimpan hasil baca di sistemnya. Pembuatan invoice dan kuitansi tetap melalui proses Keuangan ERP.

## Kontrak data yang perlu disepakati

**Booking dari FIMO.** Usulan GET /integrations/v1/bookings?cursor=… dan GET /integrations/v1/bookings/{booking_id}. Satu booking_id adalah UUID grup kontrak (booking_groups.id), satu reference_no adalah nomor REF yang dibaca staf. Sertakan perusahaan, materi, periode tayang, status per penempatan, daftar media outdoor/indoor dengan identitas bus, atau App dengan tipe iklan. Sertakan versi data, mata uang IDR, dasar pajak, nominal PPN, nilai asli, nilai efektif setelah Override Total, serta rincian termin berupa installment_id, urutan, jatuh tempo PKS dan pokok. Booking lama tanpa jadwal mengirim daftar termin kosong. Nilai yang belum tersedia dikirim null. Kedua pihak perlu menyamakan dasar pajak, diskon dan pembulatan sebelum membandingkan nominal.

**Keuangan dari ERP.** Vendor dapat memakai URL yang sudah dimiliki. Minimum yang dibutuhkan adalah daftar perubahan berpaginasi dan detail dokumen berdasarkan ID stabil. Untuk invoice, kirim ID, nomor, tanggal terbit, jatuh tempo invoice, status, nilai, mata uang dan basis pajak. Untuk pembayaran, kirim ID transaksi dan alokasi, nomor kuitansi, tanggal diterima, nominal per alokasi, invoice terkait dan status termasuk reversal. Sertakan booking_id atau REF, serta installment_id bila diketahui. Gunakan tanggal bisnis YYYY-MM-DD (Asia/Jakarta), timestamp pembaruan dengan zona waktu, dan nominal sebagai string desimal. Satu invoice dapat memuat beberapa termin, satu termin dapat menerima beberapa pembayaran. Tanggal jatuh tempo PKS dan tanggal jatuh tempo invoice disimpan terpisah.

Contoh potongan respons pembayaran dari vendor dengan data sintetis:

```json
{
  "document_id": "ERP-PAY-001",
  "revision": 2,
  "status": "posted",
  "receipt_number": "KUI-UJI-001",
  "received_on": "2026-07-28",
  "updated_at": "2026-07-28T14:30:00+07:00",
  "allocations": [{
    "allocation_id": "ERP-ALLOC-001",
    "invoice_id": "ERP-INV-001",
    "reference_no": "REF-UJI-001",
    "installment_id": "213c92a9-3390-42c9-a02b-cbeafb79d182",
    "currency": "IDR",
    "amount": "5000000.00"
  }]
}
```

**Pull sebagai jalur utama.** Untuk pembacaan pertama, sepakati tanggal awal dan cakupan REF. Halaman perubahan membawa cursor lanjutan yang stabil, termasuk revisi, void dan reversal. Simpan kemajuan hanya sesudah halaman berhasil diproses. Jika cursor kedaluwarsa, baca ulang rentang aman dan deduplikasi berdasarkan sumber, ID dan revisi. Jika layanan gagal, tampilkan waktu baca terakhir dan pertahankan hasil terakhir yang berhasil.

**Webhook opsional.** Jika vendor mendukung notifikasi, ERP dapat POST ke endpoint khusus penerima notifikasi FIMO dengan event_id, document_id, revision dan timestamp. Verifikasi tanda tangan HMAC atas payload mentah dan timestamp, batasi umur notifikasi dan abaikan pengulangan event_id. Callback hanya mengantrekan pembacaan ulang melalui GET. Hak ini terpisah dari token baca booking. Untuk kebijakan literal GET-only, cukup aktifkan pull. Jika vendor hanya punya webhook dan tidak punya API baca, perlu kontrak payload lengkap serta mekanisme replay terpisah.

## Rekap dan konfirmasi dalam FIMO

1. **Sync ERP** membaca data dan menyiapkan pratinjau per REF. Staf melihat nilai kontrak setelah override, pokok termin, dokumen ERP, nilai sebelum dan sesudah, serta alasan usulan. Bandingkan invoice penuh dengan kontrak atau invoice termin dengan bagian yang ditagih. Bandingkan kuitansi dengan alokasi termin.
2. Cocokkan dengan ID stabil. Bila dokumen lama hanya memiliki REF, kaitkan di tingkat kontrak. Alokasi ambigu, mata uang berbeda atau selisih terhadap dasar nominal yang sama diberi status **Perlu ditinjau**. Identitas perusahaan, pelat atau kesamaan nominal saja tidak cukup untuk penerapan otomatis.
3. Hanya staf FIMO berizin yang menekan **Konfirmasi & Terapkan** dapat menerima perubahan di FIMO. Validasi ulang revisi booking, override, termin dan dokumen ERP terhadap pratinjau, lalu simpan alokasi, status dan audit dalam satu transaksi. Jika revisi berubah, tampilkan rekap baru. Menutup panel membatalkan usulan. Pembacaan dan notifikasi tidak menerbitkan dokumen di ERP.
4. Usulan untuk keputusan pemilik FIMO: tawarkan BOOKING → BERJALAN setelah termin pertama lunas dan periode tayang sudah mulai. Pembayaran lebih awal boleh dikonfirmasi sebagai lunas dengan status operasional tetap BOOKING. Status per penempatan dan pengecualian seperti PROSES ditampilkan untuk peninjauan. Invoice terbit saja, void maupun reversal tidak langsung mengubah status tayang. Konfirmasi mencatat pengguna, waktu, REF, revisi sumber dan perubahan yang diterapkan.
5. Gunakan identitas transaksi dan alokasi untuk mencegah kuitansi ganda. Revisi yang lebih baru menggantikan hasil lama melalui jejak koreksi. Pembacaan ulang, klik konfirmasi ganda dan notifikasi terlambat tidak boleh menggandakan nilai atau menimpa versi terbaru.

## Yang diminta dari vendor

Mohon kirim dokumentasi API sandbox, metode autentikasi read-only, batas akses data, paginasi, batas frekuensi, serta contoh anonim invoice penuh, invoice per termin, pembayaran sebagian dan dokumen dibatalkan. Konfirmasikan kolom existing yang dapat memuat REF FIMO dan referensi termin, ID stabil dokumen/alokasi, mekanisme membaca revisi, dan kemampuan ERP membaca booking dari API FIMO. Kredensial sandbox disalurkan melalui kanal rahasia terpisah.

Uji bersama dengan satu REF bernilai efektif Rp10 juta setelah override dan dua termin Rp5 juta. Kuitansi termin pertama Rp5 juta harus tampil lunas untuk termin pertama saja. Baca ulang dokumen dan tekan konfirmasi dua kali, hasilnya tetap satu alokasi. Uji juga pembayaran sebelum tayang, invoice dengan nominal berbeda, perubahan override setelah pratinjau, serta transaksi yang dibatalkan. Kredensial baca masing-masing pihak harus ditolak saat dipakai untuk mengubah dokumen bisnis pada sistem lawan.
