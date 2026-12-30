(function () {
  "use strict";

  const books = [
    {
      id: "book-cloud-computing",
      isbn: "9780133387520",
      title: "Cloud Computing",
      subtitle: "Concepts, Technology & Architecture",
      author: "Thomas Erl, Zaigham Mahmood et Ricardo Puttini",
      totalCopies: 3,
      availableCopies: 3,
      cover: "assets/covers/cloud-computing.jpg"
    },
    {
      id: "book-azure-essentials",
      isbn: "9780735697225",
      title: "Microsoft Azure Essentials",
      subtitle: "Fundamentals of Azure",
      author: "Michael Collier et Robin Shahan",
      totalCopies: 2,
      availableCopies: 2,
      cover: "assets/covers/azure-essentials.jpg"
    },
    {
      id: "book-computer-security",
      isbn: "9780134794105",
      title: "Computer Security",
      subtitle: "Principles and Practice",
      author: "William Stallings et Lawrie Brown",
      totalCopies: 2,
      availableCopies: 1,
      cover: "assets/covers/computer-security.jpg"
    },
    {
      id: "book-web-hackers-handbook",
      isbn: "9781118026472",
      title: "The Web Application Hacker’s Handbook",
      subtitle: "Finding and Exploiting Security Flaws",
      author: "Dafydd Stuttard et Marcus Pinto",
      totalCopies: 1,
      availableCopies: 1,
      cover: "assets/covers/web-hackers-handbook.jpg"
    },
    {
      id: "book-clean-code",
      isbn: "9780132350884",
      title: "Clean Code",
      subtitle: "A Handbook of Agile Software Craftsmanship",
      author: "Robert C. Martin",
      totalCopies: 3,
      availableCopies: 2,
      cover: "assets/covers/clean-code.jpg"
    },
    {
      id: "book-python-crash-course",
      isbn: "9781718502703",
      title: "Python Crash Course",
      subtitle: "A Hands-On, Project-Based Introduction",
      author: "Eric Matthes",
      totalCopies: 3,
      availableCopies: 3,
      cover: "assets/covers/python-crash-course.jpg"
    },
    {
      id: "book-data-intensive",
      isbn: "9781449373320",
      title: "Designing Data-Intensive Applications",
      subtitle: "Reliable, Scalable and Maintainable Systems",
      author: "Martin Kleppmann",
      totalCopies: 2,
      availableCopies: 2,
      cover: "assets/covers/data-intensive-applications.jpg"
    },
    {
      id: "book-computer-networks",
      isbn: "9780136764052",
      title: "Computer Networks",
      subtitle: "Networking Principles and Protocols",
      author: "Andrew S. Tanenbaum et David J. Wetherall",
      totalCopies: 2,
      availableCopies: 1,
      cover: "assets/covers/computer-networks.jpg"
    },
    {
      id: "book-algorithms",
      isbn: "9780262046305",
      title: "Introduction to Algorithms",
      subtitle: "Fourth Edition",
      author: "Thomas H. Cormen, Charles E. Leiserson et al.",
      totalCopies: 2,
      availableCopies: 2,
      cover: "assets/covers/introduction-to-algorithms.jpg"
    },
    {
      id: "book-database-systems",
      isbn: "9780078022159",
      title: "Database System Concepts",
      subtitle: "Database Design and Management",
      author: "Abraham Silberschatz, Henry F. Korth et S. Sudarshan",
      totalCopies: 2,
      availableCopies: 2,
      cover: "assets/covers/database-system-concepts.jpg"
    },
    {
      id: "book-kubernetes",
      isbn: "9781098110208",
      title: "Kubernetes: Up and Running",
      subtitle: "Dive into the Future of Infrastructure",
      author: "Brendan Burns, Joe Beda et Kelsey Hightower",
      totalCopies: 2,
      availableCopies: 1,
      cover: "assets/covers/kubernetes-up-and-running.jpg"
    },
    {
      id: "book-devops-handbook",
      isbn: "9781950508402",
      title: "The DevOps Handbook",
      subtitle: "World-Class Technology Organizations",
      author: "Gene Kim, Jez Humble, Patrick Debois et John Willis",
      totalCopies: 2,
      availableCopies: 2,
      cover: "assets/covers/devops-handbook.jpg"
    }
  ];

  function createInitialState() {
    return {
      books: books.map(function (book) {
        return { ...book };
      }),
      users: [],
      transactions: []
    };
  }

  window.BookReserveData = {
    books,
    createInitialState
  };
})();
