package io.github.druo7.journal.scheduler;

import lombok.extern.slf4j.Slf4j;
import io.github.druo7.journal.crypto.DataCipher;
import io.github.druo7.journal.entity.User;
import io.github.druo7.journal.repository.JournalEntryRepository;
import io.github.druo7.journal.repository.UserRepository;
import io.github.druo7.journal.service.EmailService;
import io.github.druo7.journal.service.JournalEntryService;
import net.javacrumbs.shedlock.spring.annotation.SchedulerLock;
import org.springframework.data.domain.Page;
import org.springframework.data.domain.PageRequest;
import org.springframework.data.domain.Sort;
import org.springframework.scheduling.annotation.Scheduled;
import org.springframework.stereotype.Component;

import java.time.Duration;
import java.time.Instant;
import java.util.List;
import java.util.Locale;

/**
 * Weekly mood email for users who opted in. Only the 1-5 day rating (never journal text or feelings) is available to the
 * server, and only for opted-in users. One user's failure never stops the others.
 */
@Slf4j
@Component
public class WeeklyReportJob {
    private static final int PAGE_SIZE = 100;

    private final UserRepository users;
    private final JournalEntryRepository entries;
    private final DataCipher cipher;
    private final EmailService email;

    public WeeklyReportJob(UserRepository users, JournalEntryRepository entries, DataCipher cipher, EmailService email) {
        this.users = users;
        this.entries = entries;
        this.cipher = cipher;
        this.email = email;
    }

    @Scheduled(cron = "${app.weekly-report.cron:0 0 9 * * SUN}", zone = "${app.weekly-report.zone:UTC}")
    @SchedulerLock(name = "weeklyReport")
    public void run() {
        Instant since = Instant.now().minus(Duration.ofDays(7));
        int sent = 0;
        int failed = 0;
        Page<User> page;
        int pageNo = 0;
        do {
            page = users.findByWeeklyReportTrue(PageRequest.of(pageNo++, PAGE_SIZE, Sort.by("id")));
            for (User user : page) {
                try {
                    if (sendFor(user, since)) {
                        sent++;
                    }
                } catch (RuntimeException e) {
                    failed++;
                    log.error("Weekly report failed for user {}", user.getId(), e);
                }
            }
        } while (page.hasNext());
        log.info("Weekly report finished: {} sent, {} failed", sent, failed);
    }

    boolean sendFor(User user, Instant since) {
        String to = cipher.decrypt(user.getEmailEnc(), io.github.druo7.journal.service.UserService.EMAIL_FIELD);
        if (to == null) {
            return false;
        }
        List<Integer> ratings = entries.findReportRatingsSince(user.getId(), since).stream()
                .map(r -> Integer.valueOf(cipher.decrypt(r, JournalEntryService.RATING_FIELD)))
                .filter(r -> r >= 1 && r <= LABELS.size())
                .toList();
        if (ratings.isEmpty()) {
            return false;
        }
        email.send(to, "Your weekly mood summary", body(user.getUsername(), ratings));
        return true;
    }

    /** Day ratings 1-5, as the app shows them. */
    static final List<String> LABELS = List.of("awful", "bad", "okay", "good", "great");

    static String label(int rating) {
        return LABELS.get(rating - 1);
    }

    /** Mean rating rounded to one decimal place. */
    static double average(List<Integer> ratings) {
        double mean = ratings.stream().mapToInt(Integer::intValue).average().orElseThrow();
        return Math.round(mean * 10) / 10.0;
    }

    static String body(String username, List<Integer> ratings) {
        double avg = average(ratings);
        int days = ratings.size();
        StringBuilder sb = new StringBuilder()
                .append("Hi ").append(username).append(",\n\n")
                .append("You rated ").append(days).append(days == 1 ? " day" : " days").append(" in the last week. ")
                .append(String.format(Locale.ROOT, "Your average was %.1f out of 5 (%s).", avg, label((int) Math.round(avg))))
                .append("\n\n");
        for (int r = LABELS.size(); r >= 1; r--) {
            final int rating = r;
            long n = ratings.stream().filter(x -> x == rating).count();
            if (n > 0) {
                sb.append("  ").append(label(r)).append(": ").append(n).append('\n');
            }
        }
        sb.append("\nYou can turn this email off in Settings.\n");
        return sb.toString();
    }
}
