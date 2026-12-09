---
layout: default
title: Projects
---
{%- include header.html -%}

<article class="projects">
    {%- include back-link.html -%}
    <h1 class="projects__title">My Projects</h1>

    <section class="projects__section">
        <h2>Featured Projects</h2>
        {%- for project in site.data.projects.featured %}
        <div class="project-card">
            <h3>{{ project.name }}</h3>
            {%- if project.description %}
            <p>{{ project.description }}</p>
            {%- endif %}
            {%- if project.tech %}
            <p><strong>Tech Stack:</strong> {{ project.tech }}</p>
            {%- endif %}
            {%- if project.status %}
            <p><strong>Status:</strong> {{ project.status }}</p>
            {%- endif %}
            {%- if project.features %}
            <p><strong>Key Features:</strong></p>
            <ul>
                {%- for feature in project.features %}
                <li>{{ feature }}</li>
                {%- endfor %}
            </ul>
            {%- endif %}
            {%- if project.links %}
            <p>{% for link in project.links %}<a href="{{ link.url }}">{{ link.title }}</a>{% unless forloop.last %} · {% endunless %}{% endfor %}</p>
            {%- endif %}
        </div>
        {%- endfor %}
    </section>
</article>
